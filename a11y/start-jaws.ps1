$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {throw 'Temporary Windows host only'}
$exe=Join-Path $env:RUNNER_TEMP 'jaws2027.exe'
Invoke-WebRequest -UseBasicParsing -Uri 'https://software.vfo.digital/JAWS/2027/2027.2610.428.400/69A563A5-77C2-47CE-A500-3388CFF30F91/J2027.2610.428.400-any.exe' -OutFile $exe -TimeoutSec 90
$sig=Get-AuthenticodeSignature $exe
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '^CN=Freedom Scientific Inc\.?,') {throw 'Invalid publisher'}
Write-Host 'Official installer verified'
$setup=Start-Process $exe -ArgumentList '/type silent /DisableExternalServices /Language enu' -PassThru
if (!$setup.WaitForExit(300000)) {throw 'Installation time limit exceeded'}
Write-Host "Installer exit code: $($setup.ExitCode)"
$jfw=Join-Path $env:ProgramFiles 'Freedom Scientific\JAWS\2027\jfw.exe'
if (!(Test-Path $jfw)) {throw 'JAWS 2027 not installed'}
Write-Host "Installed JAWS $((Get-Item $jfw).VersionInfo.ProductVersion)"
if ((Get-Service AudioSrv).Status -ne 'Running') {Start-Service AudioSrv -ErrorAction Continue}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root=[System.Windows.Automation.AutomationElement]::RootElement
$all=[System.Windows.Automation.Condition]::TrueCondition
$scope=[System.Windows.Automation.TreeScope]
if (!(Get-Process jfw -ErrorAction SilentlyContinue)) {
  Start-Process $jfw -ArgumentList '/default /nobraille'
}
$seen=@{}
for($i=0;$i -lt 12;$i++){
  Start-Sleep 2
  $windows=$root.FindAll($scope::Children,$all)
  foreach ($w in $windows) {
    try {
      $p=Get-Process -Id $w.Current.ProcessId -ErrorAction SilentlyContinue
      if (!$p -or $p.ProcessName -notmatch '^(jfw|fsactivate|fsactwiz|fslogin|FSAuth|fsauthentication|fsactivation|FSStartUpWizard|FsWelcome|FSAuthManager|ILMAuth|fslicense|JStartupWizard)$') {continue}
      $title=$w.Current.Name
      $buttons=@($w.FindAll($scope::Descendants,$all)|Where-Object { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' })
      $labels=($buttons|ForEach-Object {$_.Current.Name}) -join ' | '
      if(!$seen.ContainsKey($title+$labels)){
        $seen[$title+$labels]=$true
        Write-Host "Startup: $title controls: $labels"
      }
      foreach($b in $buttons) {
        $label=$b.Current.Name.Replace('&','').Trim()
        if ($label -match '^(Run (in |as )?(Demo(nstration)?|40[ -]Minute)( Mode)?|Continue (in )?(Demo|40[ -]Minute)( Mode)?|Continue without (signing in|an account)|Later|Skip|Remind me later|No thanks|Not now)$' -or
          ($title -match 'Startup Wizard|Getting Started' -and $label -eq 'Cancel')) {
          Write-Host "Local trial choice: $label"
          $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
          break
        }
      }
    } catch {Write-Host 'Startup window changed'}
  }
}
if (!(Get-Process jfw -ErrorAction SilentlyContinue)) {throw 'JAWS exited before the game'}
Write-Host 'JAWS process is running. Speech verification still required.'
