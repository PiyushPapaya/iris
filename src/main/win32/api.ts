import koffi from 'koffi'

/** Direct Win32 bindings. Window handles are plain numbers here. Nothing outside this folder talks to koffi. */
const user32 = koffi.load('user32.dll')
const kernel32 = koffi.load('kernel32.dll')
const dwmapi = koffi.load('dwmapi.dll')
const shell32 = koffi.load('shell32.dll')
const shcore = koffi.load('shcore.dll')
const advapi32 = koffi.load('advapi32.dll')

const EnumProc = koffi.proto('bool __stdcall EnumProc(intptr_t hwnd, intptr_t param)')

export const EnumWindows = user32.func('__stdcall', 'EnumWindows', 'bool', [koffi.pointer(EnumProc), 'intptr_t'])
export const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()')
export const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(intptr_t, _Out_ uint8_t*, int)')
export const GetClassNameW = user32.func('int __stdcall GetClassNameW(intptr_t, _Out_ uint8_t*, int)')
export const FindWindowExW = user32.func('intptr_t __stdcall FindWindowExW(intptr_t, intptr_t, str16, str16)')
export const IsWindow = user32.func('bool __stdcall IsWindow(intptr_t)')
export const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(intptr_t)')
export const IsIconic = user32.func('bool __stdcall IsIconic(intptr_t)')
export const IsZoomed = user32.func('bool __stdcall IsZoomed(intptr_t)')
export const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t, _Out_ uint8_t*)')
export const GetWindowLongW = user32.func('int32_t __stdcall GetWindowLongW(intptr_t, int)')
export const GetWindowDisplayAffinity = user32.func('bool __stdcall GetWindowDisplayAffinity(intptr_t, _Out_ uint8_t*)')
export const GetWindowRect = user32.func('bool __stdcall GetWindowRect(intptr_t, _Out_ uint8_t*)')
export const SetForegroundWindow = user32.func('bool __stdcall SetForegroundWindow(intptr_t)')
/** The async variant never waits for a hung window. */
export const ShowWindowAsync = user32.func('bool __stdcall ShowWindowAsync(intptr_t, int)')
export const SendInput = user32.func('uint32_t __stdcall SendInput(uint32_t, uint8_t*, int)')
export const GetCursorPos = user32.func('bool __stdcall GetCursorPos(_Out_ uint8_t*)')
export const GetAsyncKeyState = user32.func('int16_t __stdcall GetAsyncKeyState(int)')
export const GetLastInputInfo = user32.func('bool __stdcall GetLastInputInfo(_Inout_ uint8_t*)')
export const RegisterRawInputDevices = user32.func('bool __stdcall RegisterRawInputDevices(uint8_t*, uint32_t, uint32_t)')
export const GetRawInputData = user32.func('uint32_t __stdcall GetRawInputData(intptr_t, uint32_t, _Out_ uint8_t*, _Inout_ uint8_t*, uint32_t)')
export const GetSystemMetrics = user32.func('int __stdcall GetSystemMetrics(int)')

/** The point is passed by value: x in the lower, y in the upper half. */
export const MonitorFromPoint = user32.func('intptr_t __stdcall MonitorFromPoint(int64_t, uint32_t)')
export const GetDpiForMonitor = shcore.func('int32_t __stdcall GetDpiForMonitor(intptr_t, int, _Out_ uint8_t*, _Out_ uint8_t*)')

export const GetTickCount = kernel32.func('uint32_t __stdcall GetTickCount()')
export const OpenProcess = kernel32.func('intptr_t __stdcall OpenProcess(uint32_t, bool, uint32_t)')
export const CloseHandle = kernel32.func('bool __stdcall CloseHandle(intptr_t)')
export const QueryFullProcessImageNameW = kernel32.func('bool __stdcall QueryFullProcessImageNameW(intptr_t, uint32_t, _Out_ uint8_t*, _Inout_ uint8_t*)')

export const OpenProcessToken = advapi32.func('bool __stdcall OpenProcessToken(intptr_t, uint32_t, _Out_ uint8_t*)')
export const GetTokenInformation = advapi32.func('bool __stdcall GetTokenInformation(intptr_t, int, _Out_ uint8_t*, uint32_t, _Out_ uint8_t*)')
export const DwmGetWindowAttribute = dwmapi.func('int32_t __stdcall DwmGetWindowAttribute(intptr_t, uint32_t, _Out_ uint8_t*, uint32_t)')
export const DwmFlush = dwmapi.func('int32_t __stdcall DwmFlush()')
export const SHQueryUserNotificationState = shell32.func('int32_t __stdcall SHQueryUserNotificationState(_Out_ uint8_t*)')
export const ShellExecuteW = shell32.func('intptr_t __stdcall ShellExecuteW(intptr_t, str16, str16, str16, str16, int)')
