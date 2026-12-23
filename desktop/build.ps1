param(
    [string] $Output = (Join-Path $PSScriptRoot '..\Dizgi-Windows-x64.exe')
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$dist = Join-Path $root 'dist'
if (-not (Test-Path -LiteralPath (Join-Path $dist 'index.html'))) {
    throw 'Önce npm run build komutunu çalıştırın.'
}
$cache = if ($env:DIZGI_BUILD_CACHE) { $env:DIZGI_BUILD_CACHE } else { Join-Path $root '.cache' }
$version = '1.0.4402.50'
$nuget = Join-Path $cache 'webview2.nupkg'
$stage = Join-Path $root '.desktop'
$sdk = Join-Path $stage 'sdk'
$bundleRoot = Join-Path $stage 'package'
$runtime = Join-Path $bundleRoot 'webview'
$site = Join-Path $bundleRoot 'site'
$bundle = Join-Path $stage 'bundle.zip'
$icon = Join-Path $stage 'Dizgi.ico'
$csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { throw '.NET Framework 4.x x64 C# derleyicisi bulunamadı.' }
New-Item -ItemType Directory -Force $cache, $sdk, $runtime, $site | Out-Null
if (-not (Test-Path -LiteralPath $nuget)) {
    $base = 'https://pkgs.dev.azure.com/dnceng/public/_packaging/dotnet-public/nuget/v3/flat2/microsoft.web.webview2'
    curl.exe --fail --location --silent --show-error --retry 2 -o "$nuget.download" "$base/$version/microsoft.web.webview2.$version.nupkg"
    if ($LASTEXITCODE) { throw 'WebView2 SDK indirilemedi.' }
    Move-Item -LiteralPath "$nuget.download" -Destination $nuget
}
tar.exe -xf $nuget -C $sdk lib/net462/Microsoft.Web.WebView2.Core.dll lib/net462/Microsoft.Web.WebView2.WinForms.dll runtimes/win-x64/native/WebView2Loader.dll LICENSE.txt NOTICE.txt
if ($LASTEXITCODE) { throw 'WebView2 SDK açılamadı.' }

Copy-Item -LiteralPath (Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.Core.dll'), (Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'), (Join-Path $sdk 'runtimes\win-x64\native\WebView2Loader.dll') -Destination $runtime -Force
Get-ChildItem -LiteralPath $dist -Force | Copy-Item -Destination $site -Recurse -Force
Copy-Item -LiteralPath (Join-Path $sdk 'LICENSE.txt') -Destination (Join-Path $site 'licenses\WebView2-LICENSE.txt') -Force
Copy-Item -LiteralPath (Join-Path $sdk 'NOTICE.txt') -Destination (Join-Path $site 'licenses\WebView2-NOTICE.txt') -Force

if (Test-Path -LiteralPath $bundle) { Remove-Item -LiteralPath $bundle }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($bundleRoot, $bundle, [System.IO.Compression.CompressionLevel]::Optimal, $false)
& (Join-Path $PSScriptRoot 'build-icon.ps1') -Output $icon
$outFile = [System.IO.Path]::GetFullPath($Output)
& $csc /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 `
    "/out:$outFile" "/resource:$bundle,Dizgi.bundle.zip" `
    "/win32manifest:$(Join-Path $PSScriptRoot 'Dizgi.manifest')" "/win32icon:$icon" "/resource:$icon,Dizgi.ico" `
    /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll `
    "/reference:$(Join-Path $runtime 'Microsoft.Web.WebView2.Core.dll')" `
    "/reference:$(Join-Path $runtime 'Microsoft.Web.WebView2.WinForms.dll')" `
    (Join-Path $PSScriptRoot 'Program.cs')
if ($LASTEXITCODE) { throw 'Dizgi Windows x64 derlemesi başarısız.' }
Get-Item -LiteralPath $outFile | Select-Object Name, Length
