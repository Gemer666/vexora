using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Threading;

namespace Vexora;

public partial class MainWindow : Window
{
    readonly ApiClient api;
    readonly User me;
    readonly AppSettings settings;

    readonly ObservableCollection<ChatItem> chats = new();
    readonly ObservableCollection<MessageItem> shown = new();
    readonly ICollectionView chatsView;
    readonly Dictionary<string, List<Message>> messages = new();
    readonly Dictionary<string, bool> hasMore = new();
    readonly Dictionary<string, (string UserId, DateTime Until)> typing = new();
    readonly CancellationTokenSource cts = new();
    readonly DispatcherTimer flashTimer = new() { Interval = TimeSpan.FromSeconds(4) };

    ChatItem? active;
    DateTime lastTypingSent = DateTime.MinValue;

    public bool LoggedOut { get; private set; }

    public MainWindow(ApiClient api, User me, AppSettings settings)
    {
        InitializeComponent();
        this.api = api;
        this.me = me;
        this.settings = settings;

        MeName.Text = me.DisplayName;
        MeLogin.Text = "@" + me.Username;

        chatsView = CollectionViewSource.GetDefaultView(chats);
        chatsView.SortDescriptions.Add(new SortDescription(nameof(ChatItem.SortKey), ListSortDirection.Descending));
        chatsView.Filter = FilterChat;
        ChatList.ItemsSource = chatsView;
        MessageList.ItemsSource = shown;

        flashTimer.Tick += (_, _) =>
        {
            flashTimer.Stop();
            FlashBar.Visibility = Visibility.Collapsed;
        };
        Activated += (_, _) => MarkReadIfNeeded();
        Loaded += async (_, _) =>
        {
            await LoadChatsAsync();
            StartEvents();
        };
    }

    protected override void OnClosed(EventArgs e)
    {
        cts.Cancel();
        base.OnClosed(e);
    }

    // ---------- realtime ----------

    void StartEvents()
    {
        _ = api.RunEventsAsync(
            (name, data) => Dispatcher.BeginInvoke(new Action(() => HandleEvent(name, data))),
            ok => Dispatcher.BeginInvoke(new Action(() =>
                ConnBar.Visibility = ok ? Visibility.Collapsed : Visibility.Visible)),
            () => Dispatcher.BeginInvoke(new Action(ForceLogout)),
            cts.Token);
    }

    async void HandleEvent(string name, JsonElement data)
    {
        try
        {
            switch (name)
            {
                case "ready":
                    await LoadChatsAsync();
                    if (active != null) await LoadMessagesAsync(active.Id);
                    break;

                case "message":
                    var msg = data.GetProperty("message").Deserialize<Message>(ApiClient.Json);
                    if (msg != null) await AddMessageAsync(msg);
                    break;

                case "chat":
                    var chat = data.GetProperty("chat").Deserialize<Chat>(ApiClient.Json);
                    if (chat != null)
                    {
                        Upsert(chat);
                        chatsView.Refresh();
                        UpdateTitle();
                    }
                    break;

                case "read":
                    OnRead(data);
                    break;

                case "typing":
                    var tChat = data.GetProperty("chatId").GetString() ?? "";
                    var tUser = data.GetProperty("userId").GetString() ?? "";
                    if (tUser == me.Id) break;
                    typing[tChat] = (tUser, DateTime.UtcNow.AddSeconds(3));
                    if (active?.Id == tChat)
                    {
                        RefreshStatus();
                        _ = Task.Delay(3100).ContinueWith(_ => Dispatcher.BeginInvoke(new Action(RefreshStatus)));
                    }
                    break;

                case "presence":
                    var pUser = data.GetProperty("userId").GetString() ?? "";
                    var online = data.GetProperty("online").GetBoolean();
                    foreach (var c in chats) c.SetPresence(pUser, online);
                    RefreshStatus();
                    break;
            }
        }
        catch (Exception)
        {
            // битое событие не должно ронять клиент
        }
    }

    void OnRead(JsonElement data)
    {
        var chatId = data.GetProperty("chatId").GetString() ?? "";
        var userId = data.GetProperty("userId").GetString() ?? "";
        var ids = data.GetProperty("messageIds").EnumerateArray()
            .Select(x => x.GetString() ?? "").ToHashSet();

        if (messages.TryGetValue(chatId, out var list))
            foreach (var m in list)
                if (ids.Contains(m.Id) && !m.ReadBy.Contains(userId)) m.ReadBy.Add(userId);

        var chat = FindChat(chatId);
        if (chat != null && userId == me.Id) chat.Unread = 0;
        if (active?.Id == chatId) foreach (var it in shown) it.RaiseAll();
        UpdateTitle();
    }

    // ---------- чаты ----------

    ChatItem? FindChat(string id) => chats.FirstOrDefault(c => c.Id == id);

    ChatItem Upsert(Chat c)
    {
        var item = FindChat(c.Id);
        if (item == null)
        {
            item = new ChatItem(c, me.Id);
            chats.Add(item);
        }
        else item.Update(c);
        return item;
    }

    async Task LoadChatsAsync()
    {
        try
        {
            foreach (var c in await api.ChatsAsync()) Upsert(c);
            chatsView.Refresh();
            UpdateTitle();
            RefreshStatus();
            MarkReadIfNeeded();
        }
        catch (ApiException ex)
        {
            HandleApiError(ex);
        }
    }

    bool FilterChat(object o)
    {
        var q = FilterBox.Text.Trim();
        return q.Length == 0 || (o is ChatItem c && c.Title.Contains(q, StringComparison.CurrentCultureIgnoreCase));
    }

    void FilterBox_TextChanged(object sender, TextChangedEventArgs e)
    {
        FilterHint.Visibility = FilterBox.Text.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
        chatsView.Refresh();
    }

    async void ChatList_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (ChatList.SelectedItem is ChatItem c && c != active) await OpenChatAsync(c);
    }

    async Task OpenChatAsync(ChatItem c)
    {
        active = c;
        EmptyPane.Visibility = Visibility.Collapsed;
        ChatPane.Visibility = Visibility.Visible;
        RefreshStatus();
        InputBox.Focus();

        if (messages.ContainsKey(c.Id)) Rebuild(c, true);
        else
        {
            shown.Clear();
            UpdateOverlays(c);
        }
        MarkReadIfNeeded();
        await LoadMessagesAsync(c.Id);
    }

    void OpenChat(ChatItem c)
    {
        FilterBox.Clear();
        ChatList.SelectedItem = c;
        ChatList.ScrollIntoView(c);
    }

    // ---------- сообщения ----------

    async Task LoadMessagesAsync(string chatId)
    {
        try
        {
            var page = await api.MessagesAsync(chatId);
            messages[chatId] = page.Messages;
            hasMore[chatId] = page.HasMore;
            if (active?.Id == chatId)
            {
                Rebuild(active, true);
                MarkReadIfNeeded();
            }
        }
        catch (ApiException ex)
        {
            HandleApiError(ex);
        }
    }

    void Rebuild(ChatItem chat, bool forceBottom)
    {
        shown.Clear();
        if (messages.TryGetValue(chat.Id, out var list))
        {
            Message? prev = null;
            foreach (var m in list)
            {
                shown.Add(new MessageItem(m, chat, me.Id, prev == null || !Fmt.SameDay(prev.CreatedAt, m.CreatedAt)));
                prev = m;
            }
        }
        UpdateOverlays(chat);
        if (forceBottom) ScrollBottom();
    }

    void UpdateOverlays(ChatItem chat)
    {
        var loaded = messages.TryGetValue(chat.Id, out var list);
        LoadingText.Visibility = loaded ? Visibility.Collapsed : Visibility.Visible;
        EmptyChatText.Visibility = loaded && list!.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
        MoreButton.Visibility = hasMore.TryGetValue(chat.Id, out var more) && more
            ? Visibility.Visible : Visibility.Collapsed;
    }

    void ScrollBottom() =>
        Dispatcher.BeginInvoke(DispatcherPriority.Loaded, new Action(() => MessagesScroll.ScrollToEnd()));

    async void MoreButton_Click(object sender, RoutedEventArgs e)
    {
        var c = active;
        if (c == null || !messages.TryGetValue(c.Id, out var list) || list.Count == 0) return;
        try
        {
            var page = await api.MessagesAsync(c.Id, 50, list[0].Id);
            var oldExtent = MessagesScroll.ExtentHeight;
            var oldOffset = MessagesScroll.VerticalOffset;
            list.InsertRange(0, page.Messages);
            hasMore[c.Id] = page.HasMore;
            if (active?.Id == c.Id)
            {
                Rebuild(c, false);
                Dispatcher.BeginInvoke(DispatcherPriority.Loaded, new Action(() =>
                    MessagesScroll.ScrollToVerticalOffset(oldOffset + MessagesScroll.ExtentHeight - oldExtent)));
            }
        }
        catch (ApiException ex)
        {
            HandleApiError(ex);
        }
    }

    // Единая точка добавления сообщения (из ответа API и из SSE; дубликаты отбрасываются).
    async Task AddMessageAsync(Message m)
    {
        var chat = FindChat(m.ChatId);
        if (chat == null)
        {
            await LoadChatsAsync();
            return;
        }

        var last = chat.Data.LastMessage;
        var known = last != null && (last.Id == m.Id || last.CreatedAt > m.CreatedAt);
        if (!known)
        {
            chat.SetLast(m);
            if (m.SenderId != me.Id) chat.Unread = chat.Data.Unread + 1;
        }

        messages.TryGetValue(m.ChatId, out var list);
        if (list != null && !list.Any(x => x.Id == m.Id)) list.Add(m);
        chatsView.Refresh();

        if (active?.Id == m.ChatId)
        {
            if (list != null && !shown.Any(x => x.Data.Id == m.Id))
            {
                var nearBottom = MessagesScroll.ScrollableHeight - MessagesScroll.VerticalOffset < 80;
                var prev = shown.LastOrDefault()?.Data;
                shown.Add(new MessageItem(m, chat, me.Id, prev == null || !Fmt.SameDay(prev.CreatedAt, m.CreatedAt)));
                UpdateOverlays(chat);
                if (nearBottom || m.SenderId == me.Id) ScrollBottom();
            }
            MarkReadIfNeeded();
        }

        if (m.SenderId != me.Id && (active?.Id != m.ChatId || !IsActive)) FlashTaskbar();
        UpdateTitle();
    }

    void MarkReadIfNeeded()
    {
        var c = active;
        if (c == null || c.Data.Unread == 0 || !IsActive || WindowState == WindowState.Minimized) return;
        c.Unread = 0;
        UpdateTitle();
        _ = MarkReadAsync(c.Id);
    }

    async Task MarkReadAsync(string chatId)
    {
        try { await api.MarkReadAsync(chatId); }
        catch (Exception) { }
    }

    // ---------- отправка ----------

    async void Send_Click(object sender, RoutedEventArgs e) => await SendAsync();

    void InputBox_PreviewKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Enter && (Keyboard.Modifiers & ModifierKeys.Shift) == 0)
        {
            e.Handled = true;
            _ = SendAsync();
        }
    }

    void InputBox_TextChanged(object sender, TextChangedEventArgs e)
    {
        var c = active;
        if (c == null || InputBox.Text.Length == 0) return;
        if ((DateTime.UtcNow - lastTypingSent).TotalSeconds < 2) return;
        lastTypingSent = DateTime.UtcNow;
        _ = TypingAsync(c.Id);
    }

    async Task TypingAsync(string chatId)
    {
        try { await api.TypingAsync(chatId); }
        catch (Exception) { }
    }

    async Task SendAsync()
    {
        var c = active;
        var text = InputBox.Text.Trim();
        if (c == null || text.Length == 0) return;
        InputBox.Clear();
        try
        {
            var r = await api.SendMessageAsync(c.Id, text);
            await AddMessageAsync(r.Message);
        }
        catch (ApiException ex)
        {
            if (InputBox.Text.Length == 0) InputBox.Text = text;
            HandleApiError(ex);
        }
    }

    void CopyMessage_Click(object sender, RoutedEventArgs e)
    {
        if (sender is MenuItem { DataContext: MessageItem item })
        {
            try { Clipboard.SetText(item.Text); }
            catch (Exception) { }
        }
    }

    // ---------- диалоги ----------

    void NewChat_Click(object sender, RoutedEventArgs e) => ShowPicker(false);
    void NewGroup_Click(object sender, RoutedEventArgs e) => ShowPicker(true);

    void ShowPicker(bool group)
    {
        var dlg = new UserPickerWindow(api, group) { Owner = this };
        if (dlg.ShowDialog() == true && dlg.Result != null)
        {
            var item = Upsert(dlg.Result);
            chatsView.Refresh();
            OpenChat(item);
        }
    }

    void Search_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new SearchWindow(api, id => FindChat(id)?.Title ?? "Чат") { Owner = this };
        if (dlg.ShowDialog() == true && dlg.SelectedChatId != null)
        {
            var c = FindChat(dlg.SelectedChatId);
            if (c != null) OpenChat(c);
        }
    }

    void Logout_Click(object sender, RoutedEventArgs e)
    {
        if (MessageBox.Show(this, "Выйти из аккаунта?", "VEXORA", MessageBoxButton.YesNo,
                MessageBoxImage.Question) != MessageBoxResult.Yes) return;
        ForceLogout();
    }

    void ForceLogout()
    {
        if (LoggedOut) return;
        settings.Token = null;
        settings.Save();
        LoggedOut = true;
        Close();
    }

    // ---------- статус, заголовок, уведомления ----------

    void RefreshStatus()
    {
        var c = active;
        if (c == null) return;
        ChatTitle.Text = c.Title;
        if (typing.TryGetValue(c.Id, out var t) && t.Until > DateTime.UtcNow)
        {
            ChatStatus.Text = c.IsGroup ? $"{c.NameOf(t.UserId)} печатает…" : "печатает…";
            ChatStatus.Foreground = Palette.Accent;
            return;
        }
        ChatStatus.Foreground = Palette.Muted;
        ChatStatus.Text = c.IsGroup ? $"Участников: {c.Data.Members.Count}" : c.Online ? "в сети" : "не в сети";
    }

    void UpdateTitle()
    {
        var total = chats.Sum(c => c.Data.Unread);
        Title = total > 0 ? $"({total}) VEXORA" : "VEXORA";
    }

    void Flash(string text)
    {
        FlashText.Text = text;
        FlashBar.Visibility = Visibility.Visible;
        flashTimer.Stop();
        flashTimer.Start();
    }

    void HandleApiError(ApiException ex)
    {
        if (ex.Status == 401) ForceLogout();
        else Flash(ex.Message);
    }

    [StructLayout(LayoutKind.Sequential)]
    struct FLASHWINFO
    {
        public uint cbSize;
        public IntPtr hwnd;
        public uint dwFlags;
        public uint uCount;
        public uint dwTimeout;
    }

    [DllImport("user32.dll")]
    static extern bool FlashWindowEx(ref FLASHWINFO pwfi);

    // Мигание кнопки на панели задач, пока окно не в фокусе (FLASHW_TRAY | FLASHW_TIMERNOFG).
    void FlashTaskbar()
    {
        var hwnd = new WindowInteropHelper(this).Handle;
        if (hwnd == IntPtr.Zero) return;
        var info = new FLASHWINFO
        {
            cbSize = (uint)Marshal.SizeOf<FLASHWINFO>(),
            hwnd = hwnd,
            dwFlags = 0x0E,
            uCount = uint.MaxValue,
            dwTimeout = 0,
        };
        FlashWindowEx(ref info);
    }
}
