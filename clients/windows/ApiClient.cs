using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace Vexora;

public sealed class ApiException : Exception
{
    public int Status { get; }
    public ApiException(int status, string message) : base(message) { Status = status; }
}

/// <summary>REST + SSE клиент к api-gateway.</summary>
public sealed class ApiClient
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    readonly HttpClient http;
    public string BaseUrl { get; }
    public string? Token { get; set; }

    public ApiClient(string baseUrl)
    {
        BaseUrl = baseUrl.TrimEnd('/');
        http = new HttpClient { BaseAddress = new Uri(BaseUrl + "/"), Timeout = TimeSpan.FromSeconds(20) };
    }

    async Task<T> SendAsync<T>(HttpMethod method, string path, object? body = null)
    {
        using var req = new HttpRequestMessage(method, "api" + path);
        if (Token != null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Token);
        if (body != null) req.Content = JsonContent.Create(body, body.GetType(), null, Json);

        HttpResponseMessage res;
        try
        {
            res = await http.SendAsync(req);
        }
        catch (TaskCanceledException)
        {
            throw new ApiException(0, "Сервер не отвечает");
        }
        catch (HttpRequestException ex)
        {
            throw new ApiException(0, "Нет связи с сервером: " + ex.Message);
        }

        using (res)
        {
            var text = await res.Content.ReadAsStringAsync();
            if (!res.IsSuccessStatusCode)
            {
                var msg = $"Ошибка {(int)res.StatusCode}";
                try
                {
                    using var doc = JsonDocument.Parse(text);
                    if (doc.RootElement.TryGetProperty("error", out var e) && e.ValueKind == JsonValueKind.String)
                        msg = e.GetString() ?? msg;
                }
                catch (JsonException) { }
                throw new ApiException((int)res.StatusCode, msg);
            }
            if (string.IsNullOrWhiteSpace(text)) return default!;
            return JsonSerializer.Deserialize<T>(text, Json)!;
        }
    }

    // ---------- auth ----------
    public Task<AuthResponse> LoginAsync(string username, string password) =>
        SendAsync<AuthResponse>(HttpMethod.Post, "/auth/login", new { username, password });

    public Task<AuthResponse> RegisterAsync(string username, string password, string displayName)
    {
        var body = new Dictionary<string, string> { ["username"] = username, ["password"] = password };
        if (!string.IsNullOrWhiteSpace(displayName)) body["displayName"] = displayName;
        return SendAsync<AuthResponse>(HttpMethod.Post, "/auth/register", body);
    }

    public async Task<User> MeAsync() => (await SendAsync<MeResponse>(HttpMethod.Get, "/me")).User;

    // ---------- chats ----------
    public async Task<List<Chat>> ChatsAsync() => (await SendAsync<ChatsResponse>(HttpMethod.Get, "/chats")).Chats;

    public Task<ChatResponse> CreateDirectAsync(string userId) =>
        SendAsync<ChatResponse>(HttpMethod.Post, "/chats", new { userId });

    public Task<ChatResponse> CreateGroupAsync(string title, List<string> memberIds) =>
        SendAsync<ChatResponse>(HttpMethod.Post, "/chats", new { title, memberIds });

    public Task<MessagesResponse> MessagesAsync(string chatId, int limit = 50, string? before = null)
    {
        var url = $"/chats/{chatId}/messages?limit={limit}";
        if (before != null) url += "&before=" + Uri.EscapeDataString(before);
        return SendAsync<MessagesResponse>(HttpMethod.Get, url);
    }

    public Task<MessageResponse> SendMessageAsync(string chatId, string text) =>
        SendAsync<MessageResponse>(HttpMethod.Post, $"/chats/{chatId}/messages", new { text });

    public Task MarkReadAsync(string chatId) =>
        SendAsync<JsonElement>(HttpMethod.Post, $"/chats/{chatId}/read");

    public Task TypingAsync(string chatId) =>
        SendAsync<JsonElement>(HttpMethod.Post, $"/chats/{chatId}/typing");

    // ---------- users / search ----------
    public async Task<List<User>> FindUsersAsync(string q) =>
        (await SendAsync<UsersResponse>(HttpMethod.Get, "/users?q=" + Uri.EscapeDataString(q))).Users;

    public async Task<List<SearchHit>> SearchAsync(string q) =>
        (await SendAsync<SearchResponse>(HttpMethod.Get, "/search?q=" + Uri.EscapeDataString(q))).Results;

    // ---------- realtime (SSE) ----------
    /// <summary>
    /// Держит соединение с /api/events и переподключается каждые 3 секунды.
    /// Колбэки вызываются из фонового потока.
    /// </summary>
    public async Task RunEventsAsync(Action<string, JsonElement> onEvent, Action<bool> onConnection,
        Action onUnauthorized, CancellationToken ct)
    {
        using var sse = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
        while (!ct.IsCancellationRequested)
        {
            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Get,
                    $"{BaseUrl}/api/events?token={Uri.EscapeDataString(Token ?? "")}");
                req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));
                using var res = await sse.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
                if (res.StatusCode == HttpStatusCode.Unauthorized)
                {
                    onUnauthorized();
                    return;
                }
                res.EnsureSuccessStatusCode();
                onConnection(true);

                using var stream = await res.Content.ReadAsStreamAsync(ct);
                using var reader = new StreamReader(stream, Encoding.UTF8);
                string? ev = null;
                var data = new StringBuilder();
                while (true)
                {
                    var line = await reader.ReadLineAsync(ct);
                    if (line == null) break; // сервер закрыл соединение
                    if (line.Length == 0)
                    {
                        if (ev != null && data.Length > 0)
                        {
                            try
                            {
                                using var doc = JsonDocument.Parse(data.ToString());
                                onEvent(ev, doc.RootElement.Clone());
                            }
                            catch (JsonException) { }
                        }
                        ev = null;
                        data.Clear();
                        continue;
                    }
                    if (line[0] == ':') continue; // комментарий
                    if (line.StartsWith("event:")) ev = line.Substring(6).Trim();
                    else if (line.StartsWith("data:"))
                    {
                        if (data.Length > 0) data.Append('\n');
                        data.Append(line.Substring(5).TrimStart());
                    }
                }
            }
            catch (OperationCanceledException)
            {
                return;
            }
            catch (Exception)
            {
                // сеть недоступна — попробуем снова
            }

            onConnection(false);
            try { await Task.Delay(3000, ct); }
            catch (OperationCanceledException) { return; }
        }
    }
}
