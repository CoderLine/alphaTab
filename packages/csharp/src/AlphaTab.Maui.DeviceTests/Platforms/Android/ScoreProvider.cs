using System.IO;
using Android.App;
using Android.Content;
using Android.Database;
using Android.OS;
using Uri = Android.Net.Uri;

namespace AlphaTab.Maui.DeviceTests;

/// <summary>Serves the app's <c>canon.gp5</c> under <see cref="CanonUri"/>, like a document picker result.</summary>
[ContentProvider(new[] { Authority }, Exported = false)]
public sealed class ScoreProvider : ContentProvider
{
    public const string Authority = "net.alphatab.maui.devicetests.scores";
    public const string CanonUri = "content://" + Authority + "/canon.gp5";

    public override bool OnCreate() => true;

    public override ParcelFileDescriptor? OpenFile(Uri uri, string mode)
    {
        var file = new Java.IO.File(Context!.CacheDir, "provided-canon.gp5");
        if (!file.Exists())
        {
            using var asset = Context.Assets!.Open("canon.gp5");
            using var target = File.Create(file.AbsolutePath);
            asset.CopyTo(target);
        }

        return ParcelFileDescriptor.Open(file, ParcelFileMode.ReadOnly);
    }

    public override ICursor? Query(Uri uri, string[]? projection, string? selection, string[]? selectionArgs,
        string? sortOrder) => null;

    public override string? GetType(Uri uri) => "application/octet-stream";

    public override Uri? Insert(Uri uri, ContentValues? values) => null;

    public override int Delete(Uri uri, string? selection, string[]? selectionArgs) => 0;

    public override int Update(Uri uri, ContentValues? values, string? selection, string[]? selectionArgs) => 0;
}
