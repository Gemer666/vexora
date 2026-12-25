using System.Collections.ObjectModel;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Threading;

namespace Vexora;

public partial class SearchWindow : Window
{
    readonly ApiClient api;
    readonly Func<string, string> chatTitle;
    readonly ObservableCollection<SearchRow> rows = new();
    readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromMilliseconds(400) };

    public string? SelectedChatId { get; private set; }

    public SearchWindow(ApiClient api, Func<string, string> chatTitle)
    {
        InitializeComponent();
        this.api = api;
        this.chatTitle = chatTitle;
        ResultList.ItemsSource = rows;
        timer.Tick += async (_, _) =>
        {
            timer.Stop();
            await SearchAsync();
        };
        Loaded += (_, _) => QueryBox.Focus();
    }

    void QueryBox_TextChanged(object sender, TextChangedEventArgs e)
    {
        timer.Stop();
        timer.Start();
    }

    async Task SearchAsync()
    {
        rows.Clear();
        var q = QueryBox.Text.Trim();
        if (q.Length < 2)
        {
            InfoText.Text = "Двойной щелчок по результату открывает чат.";
            return;
        }
        try
        {
            var hits = await api.SearchAsync(q);
            foreach (var h in hits)
                rows.Add(new SearchRow
                {
                    ChatId = h.ChatId,
                    ChatTitle = chatTitle(h.ChatId),
                    Text = h.Text,
                    TimeText = Fmt.Local(h.CreatedAt).ToString("dd.MM.yyyy HH:mm"),
                });
            InfoText.Text = hits.Count == 0 ? "Ничего не найдено." : "Двойной щелчок по результату открывает чат.";
        }
        catch (ApiException ex)
        {
            InfoText.Text = ex.Message;
        }
    }

    void ResultList_MouseDoubleClick(object sender, MouseButtonEventArgs e)
    {
        if (ResultList.SelectedItem is SearchRow row)
        {
            SelectedChatId = row.ChatId;
            DialogResult = true;
        }
    }
}
