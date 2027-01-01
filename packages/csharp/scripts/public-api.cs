#:package PublicApiGenerator@11.5.4
// its serializer and the loading of assemblies need reflection, which the default of file-based programs turns off
#:property PublishAot=false
// the compiler server would outlive the script
#:property UseSharedCompilation=false

// Lists the public API of the built C# packages in api/pending/dotnet, one file per package, for scripts/check-api.mts.
// Usage in packages/csharp: dotnet run -c Release scripts/public-api.cs -- [package]...
// Without arguments, it lists the packages that were built.
using System.Diagnostics;
using System.Runtime.Loader;
using System.Text.Json;
using System.Text.RegularExpressions;
using PublicApiGenerator;

// one target framework of each package, the one with the largest API
var frameworks = new Dictionary<string, string>
{
    ["AlphaTab"] = "net10.0",
    ["AlphaTab.Avalonia"] = "net10.0",
    ["AlphaTab.Windows"] = "net8.0-windows",
    ["AlphaTab.Maui"] = "net11.0-android"
};
var output = Directory.CreateDirectory("../../api/pending/dotnet").FullName;
var packages = args.Length > 0
    ? args
    : frameworks.Keys.Where(p => File.Exists($"src/{p}/bin/Release/{frameworks[p]}/{p}.dll")).ToArray();
foreach (var package in packages)
{
    using var msbuild = Process.Start(new ProcessStartInfo("dotnet", new[]
    {
        "msbuild", $"src/{package}/{package}.csproj", "-p:Configuration=Release",
        $"-p:TargetFramework={frameworks[package]}", "-p:BuildProjectReferences=false", "-nodeReuse:false",
        "-t:ResolveReferences", "-getItem:ReferencePath", "-getProperty:TargetPath"
    }) { RedirectStandardOutput = true })!;
    var json = JsonDocument.Parse(msbuild.StandardOutput.ReadToEnd()).RootElement;
    var target = json.GetProperty("Properties").GetProperty("TargetPath").GetString()!;
    var references = json.GetProperty("Items").GetProperty("ReferencePath").EnumerateArray()
        .Select(r => r.GetProperty("FullPath").GetString()!);

    // the generator finds the base types and interfaces of other assemblies only beside the assembly
    var folder = Directory.CreateTempSubdirectory().FullName;
    foreach (var file in references.Append(target))
    {
        File.Copy(file, Path.Combine(folder, Path.GetFileName(file)), true);
    }
    var assembly = new AssemblyLoadContext(null).LoadFromAssemblyPath(Path.Combine(folder, Path.GetFileName(target)));
    var api = assembly.GeneratePublicApi(new ApiGeneratorOptions
    {
        IncludeAssemblyAttributes = false,
        // they only describe the properties in the designer of WinForms
        ExcludeAttributes = new[] { "Browsable", "Category", "Description", "DesignerSerializationVisibility" }
            .Select(name => $"System.ComponentModel.{name}Attribute").ToArray()
    });
    // one line per member: long texts are wrapped, and attributes, braces and constraints have lines of their own
    api = Regex.Replace(api, "\" \\+\\r?\\n\\s*\"", "");
    api = Regex.Replace(api, @"(?<=^\s*\[.*\])\r?\n\s*", " ", RegexOptions.Multiline);
    api = Regex.Replace(api, @"\r?\n\s*(\{\r?$|where )", " $1", RegexOptions.Multiline);
    File.WriteAllText(Path.Combine(output, $"{package}.api"), api.ReplaceLineEndings("\n") + "\n");
    Console.WriteLine($"Listed the public API of {package} ({frameworks[package]}).");
    Directory.Delete(folder, true);
}
