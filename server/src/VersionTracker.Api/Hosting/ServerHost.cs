// Composition root: loads ServerOptions, wires the layers (FileDocumentStore, PathLocks, PermissionAuthorizer, StorageService, ActorResolver), configures Kestrel and the optional CORS allow-list, bootstraps the data folder and logs that permissions are enforced by the server rules.
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using VersionTracker.Api.Endpoints;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Bootstrap;
using VersionTracker.Application.Exports;
using VersionTracker.Application.Identity;
using VersionTracker.Application.Storage;
using VersionTracker.Application.Time;
using VersionTracker.Infrastructure.Exports;
using VersionTracker.Infrastructure.Files;

namespace VersionTracker.Api.Hosting
{
    /// <summary>Builds and prepares the web application.</summary>
    public static class ServerHost
    {
        /// <summary>Builds the app, bootstraps the data folder (create-only-if-missing) and returns it ready to run. Throws ServerStartupException when it must not start. configureServices (tests) runs after the standard registrations.</summary>
        public static async Task<WebApplication> CreateAsync(string[] args, System.Action<IServiceCollection>? configureServices = null)
        {
            WebApplicationBuilder builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args, ContentRootPath = System.AppContext.BaseDirectory });
            ServerOptions options = ServerOptions.Load(builder.Configuration, args);
            options.Validate();

            builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Parse(options.BindAddress), options.Port));
            builder.Services.AddSingleton(options);
            builder.Services.AddSingleton<IClock, SystemClock>();
            builder.Services.AddSingleton<IDocumentStore>(_ => new FileDocumentStore(options.DataFolder!));
            builder.Services.AddSingleton<IPathLocks, PathLocks>();
            builder.Services.AddSingleton<IAuthorizer, PermissionAuthorizer>();
            builder.Services.AddSingleton(sp => new StorageService(sp.GetRequiredService<IDocumentStore>(), sp.GetRequiredService<IAuthorizer>(), sp.GetRequiredService<IPathLocks>(), sp.GetRequiredService<IClock>()));
            builder.Services.AddSingleton<ActorResolver>();
            builder.Services.AddSingleton<PermissionsSetup>();
            builder.Services.AddSingleton<FolderBootstrap>();
            builder.Services.AddSingleton<IPdfPrinter>(_ => new BrowserPdfPrinter());
            builder.Services.AddSingleton<IExportFolders>(_ => new ExportFolders(options.DataFolder!));
            builder.Services.AddSingleton<IFolderPicker>(_ => new WindowsFolderPicker(IPAddress.IsLoopback(IPAddress.Parse(options.BindAddress))));
            builder.Services.AddSingleton(sp => new CompletionExporter(sp.GetRequiredService<StorageService>(), sp.GetRequiredService<IPdfPrinter>(), sp.GetRequiredService<IExportFolders>()));
            builder.Services.AddSingleton<ExportMethods>();
            builder.Services.AddSingleton<StoreMethods>();
            if (options.AllowedOrigins.Count > 0)
            {
                builder.Services.AddCors(c => c.AddDefaultPolicy(p => p.WithOrigins(options.AllowedOrigins.ToArray()).WithMethods("GET", "POST").WithHeaders("Content-Type", ApiEndpoints.UserHeader)));
            }

            configureServices?.Invoke(builder.Services);

            WebApplication app = builder.Build();
            if (options.AllowedOrigins.Count > 0) app.UseCors();
            app.MapApi();

            ILogger log = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("VersionTracker");
            FolderBootstrap bootstrap = app.Services.GetRequiredService<FolderBootstrap>();
            await bootstrap.EnsureFoldersAsync();
            EnsureConfigResult ensured = await bootstrap.EnsureConfigAsync(app.Services.GetRequiredService<IClock>().NowIso());
            if (ensured.Errors.Count > 0) throw new ServerStartupException("Could not prepare the data folder: " + string.Join("; ", ensured.Errors));
            log.LogInformation("Data folder {Folder}: settings.json {Settings}, users.json {Users}", ((FileDocumentStore)app.Services.GetRequiredService<IDocumentStore>()).Root, ensured.Settings, ensured.Users);
            log.LogInformation("Permissions are enforced by the server rules.");
            if (options.AllowedOrigins.Count > 0) log.LogInformation("CORS allowed origins: {Origins}", string.Join(", ", options.AllowedOrigins));
            return app;
        }
    }
}
