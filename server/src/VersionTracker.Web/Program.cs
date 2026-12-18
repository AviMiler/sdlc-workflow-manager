// Entry point of the Version Tracker web host (serves the page for server mode): builds the host, runs it; a refused start prints the reason and exits with code 1.
using System;
using Microsoft.AspNetCore.Builder;
using VersionTracker.Web.Hosting;

try
{
    WebApplication app = PageHost.Create(args);
    await app.RunAsync();
    return 0;
}
catch (WebStartupException e)
{
    Console.Error.WriteLine("Version Tracker web host did not start: " + e.Message);
    return 1;
}
