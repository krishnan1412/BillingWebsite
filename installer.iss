; Inno Setup Script for VK Malligai Kadai (Created by Nizhal Technologies)
; Download free Inno Setup from https://jrsoftware.org/isinfo.php
; Step 1: Run build_windows_exe.bat
; Step 2: Open this file in Inno Setup and click Build -> Compile

[Setup]
AppName=VK Malligai Kadai
AppVersion=1.0.0
AppPublisher=Nizhal Technologies
DefaultDirName={autopf}\VK Malligai Kadai
DefaultGroupName=VK Malligai Kadai
OutputDir=release
OutputBaseFilename=VK_Malligai_Setup
Compression=lzma
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "backend\dist\VK_Malligai_Kadai\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\VK Malligai Kadai"; Filename: "{app}\VK_Malligai_Kadai.exe"
Name: "{autodesktop}\VK Malligai Kadai"; Filename: "{app}\VK_Malligai_Kadai.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\VK_Malligai_Kadai.exe"; Description: "Launch VK Malligai Kadai"; Flags: nowait postinstall skipifsilent
