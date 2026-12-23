; La versione viene dall'exe compilato, quindi da Cargo.toml: non si scrive qui.
#define AppVer GetStringFileInfo("target\release\aegis-desktop.exe", "ProductVersion")
[Setup]
#ifdef QA
AppId=AegisBrowserIsolatedQA
Uninstallable=no
CloseApplications=no
UsePreviousAppDir=no
#else
AppId=AegisBrowserPreview
#endif
AppName=AegisBrowser Preview
AppVersion={#AppVer}
VersionInfoVersion={#AppVer}.0
VersionInfoProductName=AegisBrowser
VersionInfoDescription=Installazione di AegisBrowser
DefaultDirName={localappdata}\Programs\AegisBrowser
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
OutputDir=.
OutputBaseFilename=AegisBrowser-Setup
WizardStyle=modern dark
SetupIconFile=installer\aegis.ico
WizardImageFile=installer\panel.bmp
WizardSmallImageFile=installer\badge.bmp
DisableWelcomePage=no
WizardSizePercent=110
Compression=lzma2/fast
[Messages]
WelcomeLabel1=Benvenuto in AegisBrowser
WelcomeLabel2=Il programma installerà AegisBrowser per il tuo account Windows.%n%nSe stai aggiornando il browser, chiudi le finestre di Aegis prima di continuare. I preferiti e le impostazioni restano nel tuo profilo.%n%nPer navigare serve Microsoft Edge WebView2 Runtime.
SelectDirLabel3=Scegli dove installare AegisBrowser.

[Setup]
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\aegis-browser.exe

[Languages]
Name: "italian"; MessagesFile: "compiler:Languages\Italian.isl"
[Tasks]
Name: "desktopicon"; Description: "Crea un collegamento sul desktop"; Flags: unchecked
[Files]
[Registry]
#ifndef QA
; Rende Aegis selezionabile come browser predefinito. La scelta resta all'utente.
Root: HKCU; Subkey: "Software\Classes\AegisBrowserURL"; ValueType: string; ValueData: "AegisBrowser"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\AegisBrowserURL\DefaultIcon"; ValueType: string; ValueData: "{app}\aegis.ico"
Root: HKCU; Subkey: "Software\Classes\AegisBrowserURL\shell\open\command"; ValueType: string; ValueData: """{app}\aegis-browser.exe"" ""%1"""
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\AegisBrowser"; ValueType: string; ValueData: "AegisBrowser"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\AegisBrowser\shell\open\command"; ValueType: string; ValueData: """{app}\aegis-browser.exe"""
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\AegisBrowser\Capabilities"; ValueType: string; ValueName: "ApplicationName"; ValueData: "AegisBrowser"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\AegisBrowser\Capabilities"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "Browser AegisBrowser"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\AegisBrowser\Capabilities\URLAssociations"; ValueType: string; ValueName: "http"; ValueData: "AegisBrowserURL"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\AegisBrowser\Capabilities\URLAssociations"; ValueType: string; ValueName: "https"; ValueData: "AegisBrowserURL"
Root: HKCU; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "AegisBrowser"; ValueData: "Software\Clients\StartMenuInternet\AegisBrowser\Capabilities"; Flags: uninsdeletevalue
#endif
[Code]
function HasRuntime(Root: Integer; Path: String): Boolean;
var Version: String;
begin
  Result := RegQueryStringValue(Root, Path + '\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version)
    and (Version <> '') and (Version <> '0.0.0.0');
end;
function InitializeSetup(): Boolean;
var Code: Integer;
begin
  Result := True;
  if HasRuntime(HKLM32, 'SOFTWARE') or HasRuntime(HKCU, 'Software') then exit;
  if SuppressibleMsgBox('Manca Microsoft Edge WebView2 Runtime, necessario per navigare.' + #13#10 + 'Aprire la pagina di download?', mbConfirmation, MB_YESNO, IDNO) = IDYES then
    ShellExec('open', 'https://developer.microsoft.com/microsoft-edge/webview2/', '', '', SW_SHOWNORMAL, ewNoWait, Code);
end;
[InstallDelete]
Type: files; Name: "{app}\FUNZIONI.md"
[Files]
Source: "target\release\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "target\release\aegis-desktop.exe"; DestName: "aegis-browser.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "installer\aegis.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "LICENSE"; DestDir: "{app}"; DestName: "LICENZA.txt"; Flags: ignoreversion
Source: "crates\aegis-desktop\lang\MPL-2.0.txt"; DestDir: "{app}\Licenze"; Flags: ignoreversion
Source: "crates\aegis-desktop\lang\OFL.txt"; DestDir: "{app}\Licenze"; Flags: ignoreversion
Source: "crates\aegis-desktop\lang\NOTICE.txt"; DestDir: "{app}\Licenze"; Flags: ignoreversion
Source: "crates\aegis-desktop\lang\source.json"; DestDir: "{app}\Licenze"; Flags: ignoreversion
Source: "vendor\wry\LICENSE-MIT"; DestDir: "{app}\Licenze"; DestName: "Wry-MIT.txt"; Flags: ignoreversion
#ifndef QA
[Icons]
Name: "{userprograms}\AegisBrowser Preview"; Filename: "{app}\aegis-browser.exe"; IconFilename: "{app}\aegis.ico"
Name: "{userdesktop}\AegisBrowser Preview"; Filename: "{app}\aegis-browser.exe"; IconFilename: "{app}\aegis.ico"; Tasks: desktopicon
[Run]
Filename: "{app}\aegis-browser.exe"; Description: "Avvia AegisBrowser Preview"; Flags: postinstall nowait skipifsilent unchecked
#endif


