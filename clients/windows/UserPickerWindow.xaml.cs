using System.Collections.ObjectModel;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Threading;

namespace Vexora;

public partial class UserPickerWindow : Window
{
    readonly ApiClient api;
    readonly bool group;
    readonly ObservableCollection<PickItem> items = new();
    readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromMilliseconds(350) };

    public Chat? Result { get; private set; }

    public UserPickerWindow(ApiClient api, bool group)
    {
        InitializeComponent();
        this.api = api;
        this.group = group;
        Title = group ? "Новая группа" : "Новый чат";
        TitlePanel.Visibility = group ? Visibility.Visible : Visibility.Collapsed;
        ActionBtn.Content = group ? "Создать" : "Написать";
        UserList.ItemsSource = items;
        timer.Tick += async (_, _) =>
        {
            timer.Stop();
            await SearchAsync();
        };
        Loaded += (_, _) => (group ? TitleBox : SearchBox).Focus();
    }

    void ShowError(string? text)
    {
        ErrorText.Text = text ?? "";
        ErrorText.Visibility = string.IsNullOrEmpty(text) ? Visibility.Collapsed : Visibility.Visible;
    }

    void SearchBox_TextChanged(object sender, TextChangedEventArgs e)
    {
        timer.Stop();
        timer.Start();
    }

    async Task SearchAsync()
    {
        ShowError(null);
        // Отмеченные в группе остаются, остальные заменяются новой выдачей.
        for (var i = items.Count - 1; i >= 0; i--)
            if (!items[i].IsChecked) items.RemoveAt(i);

        var q = SearchBox.Text.Trim();
        if (q.Length < 2) return;
        try
        {
            foreach (var u in await api.FindUsersAsync(q))
                if (!items.Any(x => x.User.Id == u.Id)) items.Add(new PickItem(u, group));
        }
        catch (ApiException ex)
        {
            ShowError(ex.Message);
        }
    }

    void UserList_MouseDoubleClick(object sender, MouseButtonEventArgs e)
    {
        if (!group && UserList.SelectedItem != null) Action_Click(sender, e);
    }

    async void Action_Click(object sender, RoutedEventArgs e)
    {
        ShowError(null);
        ActionBtn.IsEnabled = false;
        try
        {
            if (group)
            {
                var ids = items.Where(i => i.IsChecked).Select(i => i.User.Id).ToList();
                if (TitleBox.Text.Trim().Length == 0) { ShowError("Введите название группы"); return; }
                if (ids.Count == 0) { ShowError("Отметьте хотя бы одного участника"); return; }
                Result = (await api.CreateGroupAsync(TitleBox.Text.Trim(), ids)).Chat;
            }
            else
            {
                var sel = UserList.SelectedItem as PickItem ?? items.FirstOrDefault();
                if (sel == null) { ShowError("Найдите и выберите человека"); return; }
                Result = (await api.CreateDirectAsync(sel.User.Id)).Chat;
            }
            DialogResult = true;
        }
        catch (ApiException ex)
        {
            ShowError(ex.Message);
        }
        finally
        {
            ActionBtn.IsEnabled = true;
        }
    }
}
