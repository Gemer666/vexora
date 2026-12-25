using System.ComponentModel;
using System.Globalization;
using System.Runtime.CompilerServices;
using System.Windows;
using System.Windows.Media;

namespace Vexora;

public class Observable : INotifyPropertyChanged
{
    public event PropertyChangedEventHandler? PropertyChanged;
    protected void Raise([CallerMemberName] string? name = null) =>
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
    public void RaiseAll() => PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(string.Empty));
}

public static class Fmt
{
    static readonly CultureInfo Ru = new("ru-RU");
    public static DateTime Local(long ms) => DateTimeOffset.FromUnixTimeMilliseconds(ms).LocalDateTime;
    public static string Time(long ms) => Local(ms).ToString("HH:mm", Ru);
    public static string Short(long ms)
    {
        var d = Local(ms);
        return d.Date == DateTime.Today ? d.ToString("HH:mm", Ru) : d.ToString("dd.MM", Ru);
    }
    public static bool SameDay(long a, long b) => Local(a).Date == Local(b).Date;
    public static string Day(long ms)
    {
        var d = Local(ms).Date;
        if (d == DateTime.Today) return "Сегодня";
        if (d == DateTime.Today.AddDays(-1)) return "Вчера";
        return d.ToString("d MMMM yyyy", Ru);
    }
}

public static class Palette
{
    static readonly string[] AvatarColors =
    {
        "#e57373", "#f06292", "#ba68c8", "#7986cb", "#4fc3f7",
        "#4db6ac", "#81c784", "#ffb74d", "#a1887f", "#90a4ae",
    };

    static Brush Make(string hex)
    {
        var b = (SolidColorBrush)new BrushConverter().ConvertFromString(hex)!;
        b.Freeze();
        return b;
    }

    public static readonly Brush Accent = Make("#4F6DF5");
    public static readonly Brush Theirs = Make("#ECEEF5");
    public static readonly Brush Text = Make("#1B1E27");
    public static readonly Brush Muted = Make("#6B7280");
    public static readonly Brush MineMeta = Make("#D9E0FF");
    public static readonly Brush White = Make("#FFFFFF");

    static readonly Dictionary<string, Brush> cache = new();

    // Тот же хэш, что colorOf() в веб-клиенте, — цвета аватарок совпадают.
    public static Brush For(string id)
    {
        uint n = 0;
        foreach (var ch in id) n = unchecked(n * 31 + ch);
        var hex = AvatarColors[(int)(n % (uint)AvatarColors.Length)];
        if (!cache.TryGetValue(hex, out var b)) cache[hex] = b = Make(hex);
        return b;
    }
}

public sealed class ChatItem : Observable
{
    readonly string meId;
    public Chat Data { get; private set; }

    public ChatItem(Chat data, string meId) { Data = data; this.meId = meId; }

    public string Id => Data.Id;
    public bool IsGroup => Data.Type == "group";
    public string Title => Data.Title;
    public string Initial => string.IsNullOrEmpty(Title) ? "?" : Title.Substring(0, 1).ToUpperInvariant();
    public Member? Peer => IsGroup ? null : Data.Members.FirstOrDefault(m => m.Id != meId);
    public bool Online => Peer?.Online ?? false;
    public Visibility OnlineVisibility => Online ? Visibility.Visible : Visibility.Collapsed;
    public Brush AvatarBrush => Palette.For(Peer?.Id ?? Data.Id);
    public long SortKey => Data.LastMessage?.CreatedAt ?? Data.CreatedAt;
    public string TimeText => Data.LastMessage == null ? "" : Fmt.Short(Data.LastMessage.CreatedAt);

    public string Preview
    {
        get
        {
            var m = Data.LastMessage;
            if (m == null) return "Нет сообщений";
            var prefix = m.SenderId == meId ? "Вы: " : IsGroup ? NameOf(m.SenderId) + ": " : "";
            return prefix + m.Text.Replace('\n', ' ');
        }
    }

    public int Unread
    {
        get => Data.Unread;
        set { Data.Unread = value; RaiseAll(); }
    }
    public string UnreadText => Data.Unread > 99 ? "99+" : Data.Unread.ToString();
    public Visibility UnreadVisibility => Data.Unread > 0 ? Visibility.Visible : Visibility.Collapsed;

    public string NameOf(string userId) =>
        Data.Members.FirstOrDefault(m => m.Id == userId)?.DisplayName ?? "?";

    public void Update(Chat c) { Data = c; RaiseAll(); }
    public void SetLast(Message m) { Data.LastMessage = m; RaiseAll(); }

    public void SetPresence(string userId, bool online)
    {
        var mem = Data.Members.FirstOrDefault(x => x.Id == userId);
        if (mem == null) return;
        mem.Online = online;
        RaiseAll();
    }
}

public sealed class MessageItem : Observable
{
    readonly ChatItem chat;
    readonly string meId;
    public Message Data { get; }

    public MessageItem(Message data, ChatItem chat, string meId, bool newDay)
    {
        Data = data;
        this.chat = chat;
        this.meId = meId;
        DayVisibility = newDay ? Visibility.Visible : Visibility.Collapsed;
        DayText = newDay ? Fmt.Day(data.CreatedAt) : "";
    }

    public bool Mine => Data.SenderId == meId;
    public string Text => Data.Text;
    public string DayText { get; }
    public Visibility DayVisibility { get; }
    public HorizontalAlignment Align => Mine ? HorizontalAlignment.Right : HorizontalAlignment.Left;
    public Brush BubbleBrush => Mine ? Palette.Accent : Palette.Theirs;
    public Brush TextBrush => Mine ? Palette.White : Palette.Text;
    public Brush MetaBrush => Mine ? Palette.MineMeta : Palette.Muted;
    public Brush AuthorBrush => Palette.For(Data.SenderId);
    public Visibility AuthorVisibility => !Mine && chat.IsGroup ? Visibility.Visible : Visibility.Collapsed;
    public string Author => chat.NameOf(Data.SenderId);
    public string Meta => Fmt.Time(Data.CreatedAt) + (Mine ? (Data.ReadBy.Count > 1 ? " ✓✓" : " ✓") : "");
}

public sealed class PickItem : Observable
{
    bool isChecked;
    public User User { get; }
    public Visibility CheckVisibility { get; }
    public PickItem(User user, bool showCheck)
    {
        User = user;
        CheckVisibility = showCheck ? Visibility.Visible : Visibility.Collapsed;
    }
    public string Name => User.DisplayName;
    public string Login => "@" + User.Username;
    public string Initial => string.IsNullOrEmpty(Name) ? "?" : Name.Substring(0, 1).ToUpperInvariant();
    public Brush AvatarBrush => Palette.For(User.Id);
    public bool IsChecked
    {
        get => isChecked;
        set { isChecked = value; Raise(); }
    }
}

public sealed class SearchRow
{
    public string ChatId { get; init; } = "";
    public string ChatTitle { get; init; } = "";
    public string Text { get; init; } = "";
    public string TimeText { get; init; } = "";
}
