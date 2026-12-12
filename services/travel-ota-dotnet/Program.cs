using System.Text.Json;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options =>
{
    options.Limits.MaxRequestBodySize = TravelBackend.MaxJsonBytes;
});
var app = builder.Build();
using var client = new HttpClient
{
    Timeout = TimeSpan.FromSeconds(10),
    MaxResponseContentBufferSize = TravelBackend.MaxJsonBytes,
};
var travel = new TravelBackend(client);

MapFlight("/api/flights/search", "Flight search failed", travel.Search);
MapFlight("/api/flights/book", "Flight booking failed", travel.Book);
MapFlight("/api/flights/orders/query", "Order query failed", travel.Query);
MapFlight("/api/flights/payandissue", "", travel.Pay);

app.Run($"http://127.0.0.1:{Environment.GetEnvironmentVariable("SERVER_PORT") ?? "8081"}");

void MapFlight(string route, string failure, Func<JsonElement, CancellationToken, Task<object>> handle)
{
    app.MapPost(route, async (HttpRequest request, CancellationToken cancellation) =>
    {
        try
        {
            var input = await JsonSerializer.DeserializeAsync<JsonElement>(request.Body, cancellationToken: cancellation);
            if (input.ValueKind != JsonValueKind.Object)
                return Results.BadRequest("Invalid JSON request");

            var output = await handle(input, cancellation);
            return Results.Json(output);
        }
        catch (JsonException)
        {
            return Results.BadRequest("Invalid JSON request");
        }
        catch (TravelRequestException error)
        {
            return string.IsNullOrEmpty(failure)
                ? Results.BadRequest()
                : Results.BadRequest(new { error = failure, message = error.Message, timestamp = DateTimeOffset.UtcNow });
        }
    });
}
