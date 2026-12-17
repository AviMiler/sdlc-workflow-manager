// Entry point of the Version Tracker server: builds the host, runs it; a refused start prints the reason and exits with code 1.
using System;
using Microsoft.AspNetCore.Builder;
using VersionTracker.Api.Hosting;

try
{
    WebApplication app = await ServerHost.CreateAsync(args);
    await app.RunAsync();
    return 0;
}
catch (ServerStartupException e)
{
    Console.Error.WriteLine("Version Tracker server did not start: " + e.Message);
    return 1;
}
