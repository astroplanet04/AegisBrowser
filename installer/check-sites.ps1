param([ValidateSet('www.google.com','www.youtube.com','it.wikipedia.org','github.com')][string[]]$Sites=@('www.google.com','www.youtube.com','it.wikipedia.org','github.com'))
$ErrorActionPreference='Stop'
$failed=0
$checks=foreach($domain in $Sites){
  $proc=Start-Process -FilePath "$PSScriptRoot\..\target\qa\debug\aegis-desktop.exe" -ArgumentList @('--check-shell',"--site=$domain") -WindowStyle Hidden -PassThru
  [PSCustomObject]@{Domain=$domain;Task=$proc}
}
foreach($entry in $checks){
  $proc=$entry.Task
  if(!$proc.WaitForExit(45000)){throw 'Timeout WebView2'}
  $raw=Get-Content -Raw -LiteralPath (Join-Path $env:TEMP "AegisQA-$($proc.Id).json")
  Write-Output ($entry.Domain+' '+$raw)
  if($proc.ExitCode -ne 0 -or ($raw | ConvertFrom-Json).checks -ne 5){$failed++}
}
if($failed){throw "Siti da verificare manualmente ($failed)"}
