using System.Windows;

namespace Vexora;

public partial class LoginWindow : Window
{
    readonly AppSettings settings;
    bool register;

    public ApiClient? Api { get; private set; }
    public User? Me { get; private set; }

    public LoginWindow(AppSettings settings, string? error)
    {
        InitializeComponent();
        this.settings = settings;
        AddressBox.Text = settings.Address ?? "";
        PortBox.Text = settings.Port ?? "";
        UserBox.Text = settings.Username ?? "";
        if (error != null) ShowError(error);
        Loaded += (_, _) =>
        {
            if (string.IsNullOrEmpty(AddressBox.Text)) AddressBox.Focus();
            else if (string.IsNullOrEmpty(UserBox.Text)) UserBox.Focus();
            else PassBox.Focus();
        };
    }

    void ShowError(string text)
    {
        ErrorText.Text = text;
        ErrorText.Visibility = Visibility.Visible;
    }

    void Toggle_Click(object sender, RoutedEventArgs e)
    {
        register = !register;
        NamePanel.Visibility = register ? Visibility.Visible : Visibility.Collapsed;
        SubmitBtn.Content = register ? "Зарегистрироваться" : "Войти";
        ToggleBtn.Content = register ? "Уже есть аккаунт? Войти" : "Нет аккаунта? Зарегистрироваться";
        ErrorText.Visibility = Visibility.Collapsed;
    }

    async void Submit_Click(object sender, RoutedEventArgs e)
    {
        ErrorText.Visibility = Visibility.Collapsed;
        SubmitBtn.IsEnabled = false;
        try
        {
            var url = ServerUrl.Build(AddressBox.Text, PortBox.Text);
            var username = UserBox.Text.Trim();
            if (username.Length == 0 || PassBox.Password.Length == 0)
            {
                ShowError("Введите логин и пароль");
                return;
            }

            var api = new ApiClient(url);
            var r = register
                ? await api.RegisterAsync(username, PassBox.Password, NameBox.Text.Trim())
                : await api.LoginAsync(username, PassBox.Password);
            api.Token = r.Token;

            settings.Server = url;
            settings.Address = AddressBox.Text.Trim();
            settings.Port = PortBox.Text.Trim();
            settings.Username = username;
            settings.Token = r.Token;
            settings.Save();

            Api = api;
            Me = r.User;
            DialogResult = true;
        }
        catch (ServerUrl.InvalidInput ex)
        {
            ShowError(ex.Message);
        }
        catch (ApiException ex)
        {
            ShowError(ex.Message);
        }
        finally
        {
            SubmitBtn.IsEnabled = true;
        }
    }
}
