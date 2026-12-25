using System.Text.RegularExpressions;

namespace Vexora;

/// <summary>Та же логика, что в clients/desktop/lib.js: адрес + необязательный порт -> origin сервера.</summary>
public static class ServerUrl
{
    static readonly Regex SchemeRe = new("^[a-zA-Z][a-zA-Z0-9+.-]*://");
    static readonly Regex LocalRe = new(@"^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(/|$)", RegexOptions.IgnoreCase);

    public class InvalidInput : Exception
    {
        public InvalidInput(string message) : base(message) { }
    }

    public static string Build(string address, string port)
    {
        var s = (address ?? "").Trim();
        if (s.Length == 0) throw new InvalidInput("Введите адрес сервера");
        if (!SchemeRe.IsMatch(s)) s = (LocalRe.IsMatch(s) ? "http://" : "https://") + s;

        Uri uri;
        try { uri = new Uri(s); }
        catch (UriFormatException) { throw new InvalidInput("Некорректный адрес сервера"); }

        var scheme = uri.Scheme.ToLowerInvariant();
        if (scheme != "http" && scheme != "https")
            throw new InvalidInput("Допустимы только адреса http:// и https://");
        if (string.IsNullOrEmpty(uri.Host)) throw new InvalidInput("Некорректный адрес сервера");

        var p = uri.IsDefaultPort ? -1 : uri.Port;
        var ps = (port ?? "").Trim();
        if (ps.Length > 0)
        {
            if (ps.Length > 5 || !int.TryParse(ps, out p) || p < 1 || p > 65535)
                throw new InvalidInput("Порт: число от 1 до 65535");
        }
        if ((scheme == "http" && p == 80) || (scheme == "https" && p == 443)) p = -1;

        var host = uri.Host.Contains(':') && !uri.Host.StartsWith("[") ? $"[{uri.Host}]" : uri.Host;
        return $"{scheme}://{host}" + (p > 0 ? $":{p}" : "") + "/";
    }
}
