namespace Vexora;

// Контракт — docs/api/openapi.yaml. Имена свойств сопоставляются с camelCase автоматически (JsonSerializerDefaults.Web).

public class User
{
    public string Id { get; set; } = "";
    public string Username { get; set; } = "";
    public string DisplayName { get; set; } = "";
}

public class Member : User
{
    public bool Online { get; set; }
}

public class Message
{
    public string Id { get; set; } = "";
    public string ChatId { get; set; } = "";
    public string SenderId { get; set; } = "";
    public string Text { get; set; } = "";
    public long CreatedAt { get; set; }
    public List<string> ReadBy { get; set; } = new();
}

public class Chat
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "direct";
    public string Title { get; set; } = "";
    public List<Member> Members { get; set; } = new();
    public Message? LastMessage { get; set; }
    public int Unread { get; set; }
    public long CreatedAt { get; set; }
}

public class SearchHit
{
    public string Id { get; set; } = "";
    public string ChatId { get; set; } = "";
    public string SenderId { get; set; } = "";
    public string Text { get; set; } = "";
    public long CreatedAt { get; set; }
}

public class AuthResponse { public string Token { get; set; } = ""; public User User { get; set; } = new(); }
public class MeResponse { public User User { get; set; } = new(); }
public class ChatsResponse { public List<Chat> Chats { get; set; } = new(); }
public class ChatResponse { public Chat Chat { get; set; } = new(); }
public class MessagesResponse { public List<Message> Messages { get; set; } = new(); public bool HasMore { get; set; } }
public class MessageResponse { public Message Message { get; set; } = new(); }
public class UsersResponse { public List<User> Users { get; set; } = new(); }
public class SearchResponse { public List<SearchHit> Results { get; set; } = new(); }
