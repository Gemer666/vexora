using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Vexora;

/// <summary>Настройки в %APPDATA%\VEXORA\windows.json. Токен шифруется DPAPI (привязан к пользователю Windows).</summary>
public sealed class AppSettings
{
    public string? Server { get; set; }
    public string? Address { get; set; }
    public string? Port { get; set; }
    public string? Username { get; set; }
    public string? TokenProtected { get; set; }

    [JsonIgnore]
    public string? Token
    {
        get => Unprotect(TokenProtected);
        set => TokenProtected = value == null ? null : Protect(value);
    }

    static string FilePath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "VEXORA", "windows.json");

    public static AppSettings Load()
    {
        try
        {
            if (File.Exists(FilePath))
                return JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(FilePath)) ?? new AppSettings();
        }
        catch (Exception) { }
        return new AppSettings();
    }

    public void Save()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
            File.WriteAllText(FilePath, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch (Exception) { }
    }

    static string Protect(string s) =>
        Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(s), null, DataProtectionScope.CurrentUser));

    static string? Unprotect(string? s)
    {
        if (string.IsNullOrEmpty(s)) return null;
        try
        {
            return Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(s), null, DataProtectionScope.CurrentUser));
        }
        catch (Exception) { return null; }
    }
}
