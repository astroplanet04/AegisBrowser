param([switch]$Online,[switch]$Release,[switch]$Translation,[switch]$ImportCheck,[switch]$Reader,[switch]$Extensions,[switch]$ProbeBitwarden)
$ErrorActionPreference='Stop'
if($ProbeBitwarden -and $Release){throw 'Il test del download Bitwarden richiede la versione debug.'}
$mode=if($ProbeBitwarden){'--check-extensions --probe-package --check-shell'}elseif($Extensions){'--check-extensions --check-shell'}elseif($Reader){'--check-reader --check-shell'}elseif($ImportCheck){'--check-import --check-shell'}elseif($Translation){'--check-translate'}elseif($Online){'--check-web'}else{'--check-shell'}
$profileDir=if($Release){'release'}else{'debug'}
# La diagnostica esiste solo nella build con la feature qa: cartella separata dalla distribuita.
$build=@('build','-p','aegis-desktop','--features','qa','--target-dir',"$PSScriptRoot\..\target\qa")
if($Release){$build+='--release'}
& cargo @build
if($LASTEXITCODE -ne 0){throw 'Build fallita'}
$out="$PSScriptRoot\..\target\qa\$profileDir"
if(!(Test-Path "$out\WebView2Loader.dll")){Copy-Item (Get-ChildItem "$out\build\webview2-com-sys-*\out\x64\WebView2Loader.dll" | Select-Object -First 1) $out}
$proc=Start-Process -FilePath "$out\aegis-desktop.exe" -ArgumentList $mode -WindowStyle Hidden -PassThru
$timeout=if($ProbeBitwarden -or $Extensions){125000}else{51000}
if(!$proc.WaitForExit($timeout)){throw 'Timeout WebView2'}
Get-Content -Raw -LiteralPath (Join-Path $env:TEMP "AegisQA-$($proc.Id).json")
if($proc.ExitCode -ne 0){throw 'Diagnostic failed'}
