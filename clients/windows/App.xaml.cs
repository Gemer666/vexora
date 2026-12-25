using System.Windows;

namespace Vexora;

public partial class App : Application
{
    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        ShutdownMode = ShutdownMode.OnExplicitShutdown;
        try
        {
            await RunAsync();
        }
        finally
        {
            Shutdown();
        }
    }

    static async Task RunAsync()
    {
        var settings = AppSettings.Load();
        string? error = null;

        while (true)
        {
            ApiClient? api = null;
            User? me = null;

            // Автовход по сохранённому токену.
            if (!string.IsNullOrEmpty(settings.Server) && !string.IsNullOrEmpty(settings.Token))
            {
                try
                {
                    api = new ApiClient(settings.Server) { Token = settings.Token };
                    me = await api.MeAsync();
                }
                catch (ApiException ex)
                {
                    api = null;
                    me = null;
                    if (ex.Status == 401)
                    {
                        settings.Token = null;
                        settings.Save();
                    }
                    else error = ex.Message;
                }
            }

            if (api == null || me == null)
            {
                var login = new LoginWindow(settings, error);
                if (login.ShowDialog() != true) return;
                api = login.Api!;
                me = login.Me!;
                error = null;
            }

            var main = new MainWindow(api, me, settings);
            var closed = new TaskCompletionSource();
            main.Closed += (_, _) => closed.TrySetResult();
            main.Show();
            await closed.Task;
            if (!main.LoggedOut) return;
        }
    }
}
