# SPDX-License-Identifier: Apache-2.0
# Packaging flow adapted from LBEILC/StrongholdAssistant for ArkWei Desktop.
[CmdletBinding()]
param(
    [string]$Version,
    [string]$Configuration = 'Release',
    [ValidateSet('win-x64')][string]$Runtime = 'win-x64',
    [string]$AssetsDir,
    [switch]$SelfContained = $true,
    [switch]$SkipInstaller
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (!$Version) {
    $propsPath = Join-Path $root 'Directory.Build.props'
    if (Test-Path -LiteralPath $propsPath -PathType Leaf) {
        [xml]$props = Get-Content -LiteralPath $propsPath -Raw
        $Version = $props.SelectSingleNode('/Project/PropertyGroup/Version').InnerText
    }
    if (!$Version) { $Version = '0.1.0' }
}
if ($Version -cnotmatch '^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$') {
    throw "Invalid release version: $Version"
}

if (!$AssetsDir) {
    $defaultAssetsDir = Join-Path $root 'assets/runtime'
    if (Test-Path -LiteralPath $defaultAssetsDir -PathType Container) {
        $AssetsDir = $defaultAssetsDir
    }
}
if ($AssetsDir) {
    $AssetsDir = (Resolve-Path -LiteralPath $AssetsDir).ProviderPath
    if (!(Test-Path -LiteralPath $AssetsDir -PathType Container)) {
        throw "Runtime asset path must be a directory: $AssetsDir"
    }
}

if (!$SkipInstaller) {
    $compiler = Get-Command -Name ISCC.exe -CommandType Application -ErrorAction SilentlyContinue
    $iscc = if ($compiler) { $compiler.Source } else {
        foreach ($base in @(${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA)) {
            if (!$base) { continue }
            foreach ($folder in @('Inno Setup 6', 'Programs/Inno Setup 6')) {
                $candidate = Join-Path $base "$folder/ISCC.exe"
                if (Test-Path -LiteralPath $candidate -PathType Leaf) {
                    $candidate
                    break
                }
            }
            if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) { break }
        }
    }
    if (!$iscc) { throw 'Inno Setup 6 (ISCC.exe) is required. Install it or pass -SkipInstaller.' }
}

$release = Join-Path $root 'release'
$zipName = "ArkWeiDesktop-v$Version-$Runtime.zip"
$setupName = "ArkWeiDesktop-v$Version-setup.exe"
$stage = Join-Path $release ([Guid]::NewGuid().ToString('N'))
$publish = Join-Path $stage 'publish'
$appDir = Join-Path $publish 'app'
$hostProject = Join-Path $root 'src/ArkWei.Host/ArkWei.Host.csproj'
$launcherProject = Join-Path $root 'src/ArkWei.Launcher/ArkWei.Launcher.csproj'
$innoScript = Join-Path $root 'installer/ArkWeiDesktop.iss'
$selfContainedFlag = $SelfContained.IsPresent.ToString().ToLowerInvariant()

New-Item -ItemType Directory -Path $appDir -Force | Out-Null
try {
    # 1. 将 WPF 宿主与自包含 .NET 运行时发布到 app/ 子目录，保持启动根目录整洁。
    & dotnet publish $hostProject -c $Configuration -r $Runtime --self-contained $selfContainedFlag `
        "-p:Version=$Version" -p:DebugType=None -p:DebugSymbols=false -o $appDir
    if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed (exit code $LASTEXITCODE)." }
    if (!(Test-Path -LiteralPath (Join-Path $appDir 'ArkWeiDesktop.exe') -PathType Leaf)) {
        throw 'The host project must publish app/ArkWeiDesktop.exe.'
    }

    # 2. 编译轻量级原生启动器到根目录 ArkWeiDesktop.exe（对齐 StrongholdAssistant 结构）。
    $launcherOut = Join-Path $stage 'launcher'
    & dotnet build $launcherProject -c $Configuration "-p:Version=$Version" -o $launcherOut
    if ($LASTEXITCODE -ne 0) { throw "Launcher build failed (exit code $LASTEXITCODE)." }
    Copy-Item -LiteralPath (Join-Path $launcherOut 'ArkWeiDesktop.exe') -Destination (Join-Path $publish 'ArkWeiDesktop.exe') -Force

    # 3. 裁剪调试符号、XML 文档、createdump.exe 及非目标平台 runtimes。
    Get-ChildItem -LiteralPath $appDir -File -Recurse | Where-Object {
        $_.Extension -in @('.pdb', '.xml') -or $_.Name -eq 'createdump.exe'
    } | Remove-Item -Force
    $runtimesDir = Join-Path $appDir 'runtimes'
    if (Test-Path -LiteralPath $runtimesDir -PathType Container) {
        Get-ChildItem -LiteralPath $runtimesDir -Directory | Where-Object { $_.Name -ne $Runtime } | Remove-Item -Recurse -Force
    }

    # 4. 放置 ui/、data/ 和许可证文档于启动根目录。
    $uiOutput = Join-Path $publish 'ui'
    if (Test-Path -LiteralPath $uiOutput) { Remove-Item -LiteralPath $uiOutput -Recurse -Force }
    Copy-Item -LiteralPath (Join-Path $root 'src/ui') -Destination $uiOutput -Recurse -Force

    $dataOutput = Join-Path $publish 'data'
    if (Test-Path -LiteralPath $dataOutput) { Remove-Item -LiteralPath $dataOutput -Recurse -Force }
    if ($AssetsDir) {
        Copy-Item -LiteralPath $AssetsDir -Destination $dataOutput -Recurse -Force
    } else {
        Write-Host 'No season runtime assets were provided. Building without recognition data.'
    }

    foreach ($name in @('LICENSE', 'LICENSE.upstream', 'NOTICE', 'ASSETS.md')) {
        Copy-Item -LiteralPath (Join-Path $root $name) -Destination $publish -Force
    }
    $marker = Join-Path $publish 'installed.json'
    if (Test-Path -LiteralPath $marker) { Remove-Item -LiteralPath $marker -Force }

    # 5. 生成 ZIP（顺序解压时先写完依赖和数据，最后写入口程序）。
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zipPath = Join-Path $stage $zipName
    $archive = [IO.Compression.ZipFile]::Open($zipPath, [IO.Compression.ZipArchiveMode]::Create, [Text.Encoding]::UTF8)
    try {
        $entryPoints = @(
            (Get-Item -LiteralPath (Join-Path $publish 'app/ArkWeiDesktop.exe')),
            (Get-Item -LiteralPath (Join-Path $publish 'ArkWeiDesktop.exe'))
        )
        $entryNames = $entryPoints.FullName
        $files = Get-ChildItem -LiteralPath $publish -File -Recurse | Where-Object { $_.FullName -notin $entryNames }
        foreach ($file in @($files) + $entryPoints) {
            $rel = $file.FullName.Substring($publish.Length + 1).Replace('\', '/')
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $rel, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
        }
    } finally {
        $archive.Dispose()
    }

    $artifacts = @($zipName)
    if (!$SkipInstaller) {
        & $iscc "/DAppVersion=$Version" "/DPublishDir=$publish" "/DReleaseDir=$stage" $innoScript
        if ($LASTEXITCODE -ne 0) { throw "ISCC failed (exit code $LASTEXITCODE)." }
        $artifacts += $setupName
    }

    $sums = foreach ($name in $artifacts) {
        $hash = (Get-FileHash -LiteralPath (Join-Path $stage $name) -Algorithm SHA256).Hash.ToLowerInvariant()
        "$hash  $name"
    }
    [IO.File]::WriteAllText((Join-Path $stage 'SHA256SUMS.txt'), ($sums -join "`n") + "`n")
    foreach ($name in ($artifacts + 'SHA256SUMS.txt')) {
        Move-Item -LiteralPath (Join-Path $stage $name) -Destination (Join-Path $release $name) -Force
        Write-Host "Packaged release/$name"
    }
} finally {
    Remove-Item -LiteralPath $stage -Recurse -Force
}
