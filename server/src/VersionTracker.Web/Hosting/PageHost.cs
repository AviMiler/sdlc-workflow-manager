// Composition root of the web host: loads WebOptions, binds Kestrel, serves the allow-listed app files (AppFileProvider), "/" -> tracker.html and /vt-server.json ({api}); nothing else. Never touches the data folder.
using System.Collections.Generic;
using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using VersionTracker.Web.AppFiles;

namespace VersionTracker.Web.Hosting
{
    /// <summary>Builds the web application.</summary>
    public static class PageHost
    {
        /// <summary>The page reads this (same origin) to learn the API address.</summary>
        public const string ServerConfigPath = "/vt-server.json";

        /// <summary>Builds the app, ready to run. Throws WebStartupException when it must not start.</summary>
        public static WebApplication Create(string[] args)
        {
            WebApplicationBuilder builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args, ContentRootPath = System.AppContext.BaseDirectory });
            WebOptions options = WebOptions.Load(builder.Configuration, args);
            options.Validate();

            builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Parse(options.BindAddress), options.Port));
            builder.Services.AddSingleton(options);

            WebApplication app = builder.Build();
            var files = new AppFileProvider(System.IO.Path.GetFullPath(options.AppFolder!));
            app.Lifetime.ApplicationStopped.Register(files.Dispose);

            app.Use(async (ctx, next) =>
            {
                ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
                ctx.Response.Headers["Cache-Control"] = "no-cache";
                await next();
            });
            app.UseStaticFiles(new StaticFileOptions { FileProvider = files, ContentTypeProvider = ContentTypes(), ServeUnknownFileTypes = false });
            app.MapGet("/", (HttpContext ctx) => { ctx.Response.Redirect("/" + AppFileRules.StartPage); return System.Threading.Tasks.Task.CompletedTask; });
            app.MapGet(ServerConfigPath, (HttpContext ctx) =>
            {
                ctx.Response.Headers["Cache-Control"] = "no-store";
                ctx.Response.ContentType = "application/json; charset=utf-8";
                return ctx.Response.WriteAsync(JsonSerializer.Serialize(new Dictionary<string, string> { ["api"] = options.ApiUrl }));
            });

            ILogger log = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("VersionTracker.Web");
            log.LogInformation("Serving the app from {Folder} (tracker.html, js/, css/, assets/ only); the page calls the API at {Api}", System.IO.Path.GetFullPath(options.AppFolder!), options.ApiUrl);
            return app;
        }

        /// <summary>The served types, each text type with an explicit UTF-8 charset (the app's files hold Hebrew).</summary>
        private static FileExtensionContentTypeProvider ContentTypes()
        {
            var p = new FileExtensionContentTypeProvider();
            p.Mappings.Clear();
            p.Mappings[".html"] = "text/html; charset=utf-8";
            p.Mappings[".js"] = "text/javascript; charset=utf-8";
            p.Mappings[".css"] = "text/css; charset=utf-8";
            p.Mappings[".png"] = "image/png";
            p.Mappings[".ico"] = "image/x-icon";
            return p;
        }
    }
}
