using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Data.Sqlite;

var builder = WebApplication.CreateBuilder(args);
var appData = Path.Combine(builder.Environment.ContentRootPath, "App_Data");
Directory.CreateDirectory(appData);
var databasePath = Path.Combine(appData, "brightsteps.db");
var connectionString = new SqliteConnectionStringBuilder { DataSource = databasePath }.ToString();
var jsonOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web)
{
    PropertyNameCaseInsensitive = true,
};

builder.Services.AddCors(options => options.AddPolicy("frontend", policy =>
{
    policy.WithOrigins("http://127.0.0.1:5173", "http://localhost:5173")
        .AllowAnyHeader()
        .AllowAnyMethod()
        .AllowCredentials();
}));
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "brightsteps.auth";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
            ? CookieSecurePolicy.SameAsRequest
            : CookieSecurePolicy.Always;
        options.ExpireTimeSpan = TimeSpan.FromHours(8);
        options.SlidingExpiration = true;
        options.Events.OnRedirectToLogin = context =>
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };
        options.Events.OnRedirectToAccessDenied = context =>
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        };
    });
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("educator", policy => policy.RequireRole("Instructor", "Admin"));
    options.AddPolicy("administrator", policy => policy.RequireRole("Admin"));
});

var app = builder.Build();
app.UseCors("frontend");
app.UseAuthentication();
app.UseAuthorization();

await InitializeDatabaseAsync(connectionString, jsonOptions);

app.MapGet("/", () => Results.Ok(new { name = "BrightSteps API", status = "ready" }));
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));

app.MapPost("/api/auth/register", async (RegisterRequest request, HttpContext context) =>
{
    var name = request.Name?.Trim() ?? string.Empty;
    var username = request.Username?.Trim().ToLowerInvariant() ?? string.Empty;
    var password = request.Password ?? string.Empty;
    if (name.Length is < 2 or > 32)
        return Results.BadRequest(new { message = "Name must be between 2 and 32 characters." });
    if (!Regex.IsMatch(username, "^[a-z0-9._-]{3,32}$"))
        return Results.BadRequest(new { message = "Username must be 3–32 letters, numbers, dots, dashes, or underscores." });
    if (password.Length is < 12 or > 128)
        return Results.BadRequest(new { message = "Password must be at least 12 characters." });

    var role = "Learner";
    if (!string.IsNullOrWhiteSpace(request.Role) &&
        !request.Role.Equals("Learner", StringComparison.OrdinalIgnoreCase))
    {
        role = request.Role.Equals("Instructor", StringComparison.OrdinalIgnoreCase) ? "Instructor" :
            request.Role.Equals("Admin", StringComparison.OrdinalIgnoreCase) ? "Admin" : string.Empty;
        var envName = role switch
        {
            "Instructor" => "BRIGHTSTEPS_INSTRUCTOR_CODE",
            "Admin" => "BRIGHTSTEPS_ADMIN_CODE",
            _ => string.Empty,
        };
        var configuredCode = string.IsNullOrEmpty(envName) ? null : Environment.GetEnvironmentVariable(envName);
        if (role.Length == 0 || string.IsNullOrEmpty(configuredCode) ||
            !SecretMatches(request.InviteCode, configuredCode))
            return Results.Forbid();
    }

    var userId = Guid.NewGuid().ToString("N");
    var salt = RandomNumberGenerator.GetBytes(16);
    var passwordHash = HashPassword(password, salt);
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = """
        INSERT INTO Users (Id, Name, Username, PasswordSalt, PasswordHash, Role, Points, QuizzesCompleted)
        VALUES ($id, $name, $username, $salt, $hash, $role, 0, 0);
        """;
    command.Parameters.AddWithValue("$id", userId);
    command.Parameters.AddWithValue("$name", name);
    command.Parameters.AddWithValue("$username", username);
    command.Parameters.AddWithValue("$salt", Convert.ToBase64String(salt));
    command.Parameters.AddWithValue("$hash", Convert.ToBase64String(passwordHash));
    command.Parameters.AddWithValue("$role", role);
    try
    {
        await command.ExecuteNonQueryAsync();
    }
    catch (SqliteException exception) when (exception.SqliteErrorCode == 19)
    {
        return Results.Conflict(new { message = "That username is already in use." });
    }

    await SignInAsync(context, userId, name, username, role);
    return Results.Created("/api/auth/me", new AccountResponse(userId, name, username, role, 0, 0));
});

app.MapPost("/api/auth/login", async (LoginRequest request, HttpContext context) =>
{
    var username = request.Username?.Trim().ToLowerInvariant() ?? string.Empty;
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = "SELECT Id, Name, Username, PasswordSalt, PasswordHash, Role, Points, QuizzesCompleted FROM Users WHERE Username = $username;";
    command.Parameters.AddWithValue("$username", username);
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync())
        return Results.Unauthorized();

    var salt = Convert.FromBase64String(reader.GetString(3));
    var expectedHash = Convert.FromBase64String(reader.GetString(4));
    if (!CryptographicOperations.FixedTimeEquals(HashPassword(request.Password ?? string.Empty, salt), expectedHash))
        return Results.Unauthorized();

    var account = new AccountResponse(reader.GetString(0), reader.GetString(1), reader.GetString(2),
        reader.GetString(5), reader.GetInt32(6), reader.GetInt32(7));
    await reader.DisposeAsync();
    await SignInAsync(context, account.Id, account.Name, account.Username, account.Role);
    return Results.Ok(account);
});

app.MapPost("/api/auth/logout", async (HttpContext context) =>
{
    await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
    return Results.NoContent();
});

app.MapGet("/api/auth/me", async (ClaimsPrincipal principal) =>
{
    var userId = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (userId is null) return Results.Unauthorized();
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = "SELECT Id, Name, Username, Role, Points, QuizzesCompleted FROM Users WHERE Id = $id;";
    command.Parameters.AddWithValue("$id", userId);
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync()) return Results.Unauthorized();
    return Results.Ok(new AccountResponse(reader.GetString(0), reader.GetString(1), reader.GetString(2),
        reader.GetString(3), reader.GetInt32(4), reader.GetInt32(5)));
}).RequireAuthorization();

app.MapGet("/api/quizzes", async () =>
{
    var items = new List<QuizListItem>();
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = "SELECT Id, Topic, Title, Level, Summary, QuestionsJson FROM Quizzes WHERE IsPublished = 1 ORDER BY Topic, Title;";
    await using var reader = await command.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        var questions = JsonSerializer.Deserialize<List<QuestionData>>(reader.GetString(5), jsonOptions) ?? [];
        items.Add(new QuizListItem(reader.GetString(0), reader.GetString(1), reader.GetString(2),
            reader.GetString(3), reader.GetString(4), questions.Select(question =>
                new PublicQuestion(question.Prompt, question.Choices)).ToList()));
    }
    return Results.Ok(items);
});

app.MapGet("/api/quizzes/mine", async (ClaimsPrincipal principal) =>
{
    var userId = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    var isAdmin = principal.IsInRole("Admin");
    var items = new List<EditableQuiz>();
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = isAdmin
        ? "SELECT Id, Topic, Title, Level, Summary, QuestionsJson, IsReviewed, IsPublished, AuthorId FROM Quizzes ORDER BY CreatedAtUtc DESC;"
        : "SELECT Id, Topic, Title, Level, Summary, QuestionsJson, IsReviewed, IsPublished, AuthorId FROM Quizzes WHERE AuthorId = $author ORDER BY CreatedAtUtc DESC;";
    if (!isAdmin) command.Parameters.AddWithValue("$author", userId!);
    await using var reader = await command.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        items.Add(new EditableQuiz(reader.GetString(0), reader.GetString(1), reader.GetString(2),
            reader.GetString(3), reader.GetString(4), reader.GetString(5), reader.GetInt32(6) == 1,
            reader.GetInt32(7) == 1, reader.IsDBNull(8) ? null : reader.GetString(8)));
    }
    return Results.Ok(items.Select(item => new
    {
        item.Id, item.Topic, item.Title, item.Level, item.Summary, item.IsReviewed, item.IsPublished,
        Questions = JsonSerializer.Deserialize<List<QuestionData>>(item.QuestionsJson, jsonOptions) ?? [],
    }));
}).RequireAuthorization("educator");

app.MapGet("/api/quizzes/review-queue", async () =>
{
    var items = new List<EditableQuiz>();
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = """
        SELECT Id, Topic, Title, Level, Summary, QuestionsJson, IsReviewed, IsPublished, AuthorId
        FROM Quizzes WHERE IsPublished = 0 ORDER BY CreatedAtUtc;
        """;
    await using var reader = await command.ExecuteReaderAsync();
    while (await reader.ReadAsync())
        items.Add(new EditableQuiz(reader.GetString(0), reader.GetString(1), reader.GetString(2),
            reader.GetString(3), reader.GetString(4), reader.GetString(5), reader.GetInt32(6) == 1,
            reader.GetInt32(7) == 1, reader.IsDBNull(8) ? null : reader.GetString(8)));
    return Results.Ok(items.Select(item => new
    {
        item.Id, item.Topic, item.Title, item.Level, item.Summary, item.IsReviewed,
        Questions = JsonSerializer.Deserialize<List<QuestionData>>(item.QuestionsJson, jsonOptions) ?? [],
    }));
}).RequireAuthorization("administrator");

app.MapPost("/api/quizzes", async (QuizDraft draft, ClaimsPrincipal principal) =>
{
    var validation = ValidateDraft(draft);
    if (validation is not null) return Results.BadRequest(new { message = validation });
    var authorId = principal.FindFirstValue(ClaimTypes.NameIdentifier)!;
    var id = Guid.NewGuid().ToString("N");
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = """
        INSERT INTO Quizzes (Id, Topic, Title, Level, Summary, QuestionsJson, IsReviewed, IsPublished, AuthorId, CreatedAtUtc)
        VALUES ($id, $topic, $title, $level, $summary, $questions, 0, 0, $author, $created);
        """;
    AddDraftParameters(command, draft);
    command.Parameters.AddWithValue("$id", id);
    command.Parameters.AddWithValue("$author", authorId);
    command.Parameters.AddWithValue("$created", DateTimeOffset.UtcNow.ToString("O"));
    await command.ExecuteNonQueryAsync();
    return Results.Created($"/api/quizzes/{id}/edit", new { id, status = "DraftNeedsReview" });
}).RequireAuthorization("educator");

app.MapGet("/api/quizzes/{id}/edit", async (string id, ClaimsPrincipal principal) =>
{
    var record = await GetEditableQuizAsync(connectionString, id);
    if (record is null) return Results.NotFound();
    if (!CanManage(principal, record.AuthorId)) return Results.Forbid();
    return Results.Ok(record);
}).RequireAuthorization("educator");

app.MapPut("/api/quizzes/{id}", async (string id, QuizDraft draft, ClaimsPrincipal principal) =>
{
    var validation = ValidateDraft(draft);
    if (validation is not null) return Results.BadRequest(new { message = validation });
    var current = await GetEditableQuizAsync(connectionString, id);
    if (current is null) return Results.NotFound();
    if (!CanManage(principal, current.AuthorId)) return Results.Forbid();
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = """
        UPDATE Quizzes SET Topic = $topic, Title = $title, Level = $level, Summary = $summary,
            QuestionsJson = $questions, IsReviewed = 0, IsPublished = 0
        WHERE Id = $id;
        """;
    AddDraftParameters(command, draft);
    command.Parameters.AddWithValue("$id", id);
    await command.ExecuteNonQueryAsync();
    return Results.Ok(new { id, status = "DraftNeedsReview" });
}).RequireAuthorization("educator");

app.MapDelete("/api/quizzes/{id}", async (string id, ClaimsPrincipal principal) =>
{
    var current = await GetEditableQuizAsync(connectionString, id);
    if (current is null) return Results.NotFound();
    if (!CanManage(principal, current.AuthorId)) return Results.Forbid();
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = "DELETE FROM Quizzes WHERE Id = $id;";
    command.Parameters.AddWithValue("$id", id);
    await command.ExecuteNonQueryAsync();
    return Results.NoContent();
}).RequireAuthorization("educator");

app.MapPost("/api/quizzes/{id}/review", async (string id) =>
{
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = "UPDATE Quizzes SET IsReviewed = 1, IsPublished = 1 WHERE Id = $id;";
    command.Parameters.AddWithValue("$id", id);
    if (await command.ExecuteNonQueryAsync() == 0) return Results.NotFound();
    return Results.Ok(new { id, status = "Published" });
}).RequireAuthorization("administrator");

app.MapPost("/api/quizzes/{id}/attempts", async (string id, HttpContext context, ClaimsPrincipal principal) =>
{
    var quiz = await GetEditableQuizAsync(connectionString, id);
    if (quiz is null || !quiz.IsPublished) return Results.NotFound();
    var userId = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    string? guestId = null;
    if (userId is null)
    {
        guestId = GetOrCreateGuestId(context);
        await using var guestConnection = new SqliteConnection(connectionString);
        await guestConnection.OpenAsync();
        await using var guestCheck = guestConnection.CreateCommand();
        guestCheck.CommandText = "SELECT EXISTS(SELECT 1 FROM Attempts WHERE GuestId = $guest AND FinishedAtUtc IS NOT NULL);";
        guestCheck.Parameters.AddWithValue("$guest", guestId);
        if (Convert.ToInt32(await guestCheck.ExecuteScalarAsync()) == 1)
            return Results.Forbid();
    }

    var attemptId = Guid.NewGuid().ToString("N");
    var startedAt = DateTimeOffset.UtcNow;
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = """
        INSERT INTO Attempts (Id, QuizId, UserId, GuestId, StartedAtUtc)
        VALUES ($id, $quiz, $user, $guest, $started);
        """;
    command.Parameters.AddWithValue("$id", attemptId);
    command.Parameters.AddWithValue("$quiz", id);
    command.Parameters.AddWithValue("$user", (object?)userId ?? DBNull.Value);
    command.Parameters.AddWithValue("$guest", (object?)guestId ?? DBNull.Value);
    command.Parameters.AddWithValue("$started", startedAt.ToString("O"));
    await command.ExecuteNonQueryAsync();
    var questions = JsonSerializer.Deserialize<List<QuestionData>>(quiz.QuestionsJson, jsonOptions) ?? [];
    return Results.Ok(new
    {
        attemptId,
        quiz = new QuizListItem(quiz.Id, quiz.Topic, quiz.Title, quiz.Level, quiz.Summary,
            questions.Select(question => new PublicQuestion(question.Prompt, question.Choices)).ToList()),
    });
});

app.MapPost("/api/attempts/{attemptId}/submit", async (string attemptId, AttemptSubmission submission, HttpContext context, ClaimsPrincipal principal) =>
{
    var userId = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    var guestId = userId is null ? context.Request.Cookies["brightsteps.guest"] : null;
    var attempt = await GetAttemptAsync(connectionString, attemptId);
    if (attempt is null) return Results.NotFound();
    if (attempt.FinishedAtUtc is not null) return Results.Conflict(new { message = "This attempt has already been submitted." });
    if ((userId is not null && attempt.UserId != userId) ||
        (userId is null && (guestId is null || attempt.GuestId != guestId)))
        return Results.Forbid();

    var quiz = await GetEditableQuizAsync(connectionString, attempt.QuizId);
    if (quiz is null) return Results.NotFound();
    var questions = JsonSerializer.Deserialize<List<QuestionData>>(quiz.QuestionsJson, jsonOptions) ?? [];
    if (submission.Answers.Length != questions.Count ||
        questions.Where((question, index) => submission.Answers[index] < 0 ||
            submission.Answers[index] >= question.Choices.Count).Any())
        return Results.BadRequest(new { message = "Submit one valid answer index for each question." });
    var correctCount = questions.Select((question, index) => question.Answer == submission.Answers[index]).Count(correct => correct);
    var elapsed = Math.Clamp((int)(DateTimeOffset.UtcNow - attempt.StartedAtUtc).TotalSeconds, 0, questions.Count * 20);
    var secondsPerQuestion = elapsed / Math.Max(1, questions.Count);
    var score = correctCount * (100 + Math.Max(0, 20 - secondsPerQuestion));
    var finishedAt = DateTimeOffset.UtcNow;

    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var transaction = await connection.BeginTransactionAsync();
    await using (var update = connection.CreateCommand())
    {
        update.Transaction = (SqliteTransaction)transaction;
        update.CommandText = "UPDATE Attempts SET FinishedAtUtc = $finished, Score = $score, CorrectCount = $correct WHERE Id = $id AND FinishedAtUtc IS NULL;";
        update.Parameters.AddWithValue("$finished", finishedAt.ToString("O"));
        update.Parameters.AddWithValue("$score", score);
        update.Parameters.AddWithValue("$correct", correctCount);
        update.Parameters.AddWithValue("$id", attemptId);
        if (await update.ExecuteNonQueryAsync() != 1) return Results.Conflict(new { message = "This attempt has already been submitted." });
    }

    var totalPoints = score;
    if (userId is not null)
    {
        await using var pointsUpdate = connection.CreateCommand();
        pointsUpdate.Transaction = (SqliteTransaction)transaction;
        pointsUpdate.CommandText = "UPDATE Users SET Points = Points + $score, QuizzesCompleted = QuizzesCompleted + 1 WHERE Id = $id RETURNING Points;";
        pointsUpdate.Parameters.AddWithValue("$score", score);
        pointsUpdate.Parameters.AddWithValue("$id", userId);
        totalPoints = Convert.ToInt32(await pointsUpdate.ExecuteScalarAsync());
    }
    await transaction.CommitAsync();
    return Results.Ok(new { score, correctCount, totalQuestions = questions.Count, elapsedSeconds = elapsed, totalPoints });
});

app.MapGet("/api/instructor/learners", async () =>
{
    var learners = new List<LearnerReport>();
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = """
        SELECT Id, Name, Username, Points, QuizzesCompleted
        FROM Users WHERE Role = 'Learner' ORDER BY Points DESC, Name COLLATE NOCASE;
        """;
    await using var reader = await command.ExecuteReaderAsync();
    while (await reader.ReadAsync())
        learners.Add(new LearnerReport(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetInt32(3), reader.GetInt32(4)));
    return Results.Ok(learners);
}).RequireAuthorization("educator");

app.Run();

static async Task InitializeDatabaseAsync(string connectionString, JsonSerializerOptions jsonOptions)
{
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using (var command = connection.CreateCommand())
    {
        command.CommandText = """
            PRAGMA foreign_keys = ON;
            CREATE TABLE IF NOT EXISTS Users (
                Id TEXT PRIMARY KEY, Name TEXT NOT NULL, Username TEXT NOT NULL UNIQUE,
                PasswordSalt TEXT NOT NULL, PasswordHash TEXT NOT NULL, Role TEXT NOT NULL,
                Points INTEGER NOT NULL DEFAULT 0, QuizzesCompleted INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS Quizzes (
                Id TEXT PRIMARY KEY, Topic TEXT NOT NULL, Title TEXT NOT NULL, Level TEXT NOT NULL,
                Summary TEXT NOT NULL, QuestionsJson TEXT NOT NULL, IsReviewed INTEGER NOT NULL,
                IsPublished INTEGER NOT NULL, AuthorId TEXT NULL REFERENCES Users(Id) ON DELETE SET NULL,
                CreatedAtUtc TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS Attempts (
                Id TEXT PRIMARY KEY, QuizId TEXT NOT NULL REFERENCES Quizzes(Id) ON DELETE CASCADE,
                UserId TEXT NULL REFERENCES Users(Id) ON DELETE SET NULL, GuestId TEXT NULL,
                StartedAtUtc TEXT NOT NULL, FinishedAtUtc TEXT NULL, Score INTEGER NULL, CorrectCount INTEGER NULL
            );
            CREATE INDEX IF NOT EXISTS IX_Attempts_UserId ON Attempts(UserId);
            CREATE INDEX IF NOT EXISTS IX_Attempts_GuestId ON Attempts(GuestId);
            """;
        await command.ExecuteNonQueryAsync();
    }

    await using var countCommand = connection.CreateCommand();
    countCommand.CommandText = "SELECT COUNT(*) FROM Quizzes;";
    if (Convert.ToInt32(await countCommand.ExecuteScalarAsync()) > 0) return;

    var seedPath = Path.Combine(AppContext.BaseDirectory, "content", "quizzes.json");
    if (!File.Exists(seedPath))
        throw new FileNotFoundException("Starter quiz data was not copied to the API output folder.", seedPath);
    var seedQuizzes = JsonSerializer.Deserialize<List<SeedQuiz>>(await File.ReadAllTextAsync(seedPath), jsonOptions)
        ?? throw new InvalidDataException("Starter quiz data could not be read.");
    foreach (var quiz in seedQuizzes)
    {
        await using var insert = connection.CreateCommand();
        insert.CommandText = """
            INSERT INTO Quizzes (Id, Topic, Title, Level, Summary, QuestionsJson, IsReviewed, IsPublished, AuthorId, CreatedAtUtc)
            VALUES ($id, $topic, $title, $level, $summary, $questions, 1, 1, NULL, $created);
            """;
        insert.Parameters.AddWithValue("$id", quiz.Id);
        insert.Parameters.AddWithValue("$topic", quiz.Topic);
        insert.Parameters.AddWithValue("$title", quiz.Title);
        insert.Parameters.AddWithValue("$level", quiz.Level);
        insert.Parameters.AddWithValue("$summary", quiz.Summary);
        insert.Parameters.AddWithValue("$questions", JsonSerializer.Serialize(quiz.Questions, jsonOptions));
        insert.Parameters.AddWithValue("$created", DateTimeOffset.UtcNow.ToString("O"));
        await insert.ExecuteNonQueryAsync();
    }
}

static void AddDraftParameters(SqliteCommand command, QuizDraft draft)
{
    command.Parameters.AddWithValue("$topic", draft.Topic.Trim());
    command.Parameters.AddWithValue("$title", draft.Title.Trim());
    command.Parameters.AddWithValue("$level", draft.Level.Trim());
    command.Parameters.AddWithValue("$summary", draft.Summary.Trim());
    command.Parameters.AddWithValue("$questions", JsonSerializer.Serialize(draft.Questions));
}

static string? ValidateDraft(QuizDraft draft)
{
    if (string.IsNullOrWhiteSpace(draft.Title) || draft.Title.Trim().Length > 80) return "Quiz title is required and must be 80 characters or fewer.";
    if (string.IsNullOrWhiteSpace(draft.Topic) || draft.Topic.Trim().Length > 80) return "A valid quiz topic is required.";
    if (string.IsNullOrWhiteSpace(draft.Summary) || draft.Summary.Trim().Length > 160) return "A short description is required and must be 160 characters or fewer.";
    if (draft.Level is null || draft.Level.Trim().Length > 32) return "Level must be 32 characters or fewer.";
    if (draft.Questions is null || draft.Questions.Count is < 1 or > 20) return "A quiz needs between 1 and 20 questions.";
    foreach (var question in draft.Questions)
    {
        if (string.IsNullOrWhiteSpace(question.Prompt) || question.Prompt.Trim().Length > 240) return "Each question needs a prompt of 240 characters or fewer.";
        if (question.Choices is null || question.Choices.Count is < 2 or > 4 || question.Choices.Any(choice => string.IsNullOrWhiteSpace(choice) || choice.Length > 100))
            return "Each question needs 2–4 non-empty answer choices, each 100 characters or fewer.";
        if (question.Answer < 0 || question.Answer >= question.Choices.Count) return "Each question must identify one of its answer choices as correct.";
        if (question.Explanation is null || question.Explanation.Length > 240) return "Answer explanations must be 240 characters or fewer.";
    }
    return null;
}

static async Task<EditableQuiz?> GetEditableQuizAsync(string connectionString, string id)
{
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = "SELECT Id, Topic, Title, Level, Summary, QuestionsJson, IsReviewed, IsPublished, AuthorId FROM Quizzes WHERE Id = $id;";
    command.Parameters.AddWithValue("$id", id);
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync()) return null;
    return new EditableQuiz(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3),
        reader.GetString(4), reader.GetString(5), reader.GetInt32(6) == 1, reader.GetInt32(7) == 1,
        reader.IsDBNull(8) ? null : reader.GetString(8));
}

static async Task<AttemptRecord?> GetAttemptAsync(string connectionString, string id)
{
    await using var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = "SELECT Id, QuizId, UserId, GuestId, StartedAtUtc, FinishedAtUtc FROM Attempts WHERE Id = $id;";
    command.Parameters.AddWithValue("$id", id);
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync()) return null;
    return new AttemptRecord(reader.GetString(0), reader.GetString(1), reader.IsDBNull(2) ? null : reader.GetString(2),
        reader.IsDBNull(3) ? null : reader.GetString(3), DateTimeOffset.Parse(reader.GetString(4)),
        reader.IsDBNull(5) ? null : reader.GetString(5));
}

static bool CanManage(ClaimsPrincipal principal, string? authorId)
{
    return principal.IsInRole("Admin") ||
        (principal.IsInRole("Instructor") && authorId == principal.FindFirstValue(ClaimTypes.NameIdentifier));
}

static string GetOrCreateGuestId(HttpContext context)
{
    var existing = context.Request.Cookies["brightsteps.guest"];
    if (!string.IsNullOrWhiteSpace(existing) && Guid.TryParseExact(existing, "N", out _)) return existing;
    var guestId = Guid.NewGuid().ToString("N");
    context.Response.Cookies.Append("brightsteps.guest", guestId, new CookieOptions
    {
        HttpOnly = true,
        SameSite = SameSiteMode.Lax,
        Secure = context.Request.IsHttps,
        Expires = DateTimeOffset.UtcNow.AddDays(365),
        IsEssential = true,
    });
    return guestId;
}

static bool SecretMatches(string? provided, string configured)
{
    if (string.IsNullOrEmpty(provided)) return false;
    var providedBytes = Encoding.UTF8.GetBytes(provided);
    var configuredBytes = Encoding.UTF8.GetBytes(configured);
    return providedBytes.Length == configuredBytes.Length &&
        CryptographicOperations.FixedTimeEquals(providedBytes, configuredBytes);
}

static byte[] HashPassword(string password, byte[] salt) =>
    Rfc2898DeriveBytes.Pbkdf2(password, salt, 310_000, HashAlgorithmName.SHA256, 32);

static async Task SignInAsync(HttpContext context, string id, string name, string username, string role)
{
    var claims = new[]
    {
        new Claim(ClaimTypes.NameIdentifier, id),
        new Claim(ClaimTypes.Name, name),
        new Claim("preferred_username", username),
        new Claim(ClaimTypes.Role, role),
    };
    var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
    await context.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
        new ClaimsPrincipal(identity), new AuthenticationProperties { IsPersistent = true });
}

sealed record RegisterRequest(string? Name, string? Username, string? Password, string? Role, string? InviteCode);
sealed record LoginRequest(string? Username, string? Password);
sealed record AccountResponse(string Id, string Name, string Username, string Role, int Points, int QuizzesCompleted);
sealed record QuizDraft(string Topic, string Title, string Level, string Summary, List<QuestionData> Questions);
sealed record QuestionData(string Prompt, List<string> Choices, int Answer, string? Explanation);
sealed record PublicQuestion(string Prompt, List<string> Choices);
sealed record QuizListItem(string Id, string Topic, string Title, string Level, string Summary, List<PublicQuestion> Questions);
sealed record EditableQuiz(string Id, string Topic, string Title, string Level, string Summary, string QuestionsJson, bool IsReviewed, bool IsPublished, string? AuthorId);
sealed record AttemptSubmission(int[] Answers);
sealed record AttemptRecord(string Id, string QuizId, string? UserId, string? GuestId, DateTimeOffset StartedAtUtc, string? FinishedAtUtc);
sealed record LearnerReport(string Id, string Name, string Username, int Points, int QuizzesCompleted);
sealed record SeedQuiz(string Id, string Topic, string Title, string Level, string Summary, List<QuestionData> Questions);
