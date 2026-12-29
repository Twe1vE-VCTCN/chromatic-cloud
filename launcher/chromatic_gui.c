/*
 * chromatic_gui.c - 中文原生 Win32 图形界面启动器
 * 编译（MSVC x64）：见 build_loader.bat
 */
#include "loader_core.h"
#include <commdlg.h>
#include <shellapi.h>
#include <uxtheme.h>
#include <process.h>
#include <locale.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#pragma comment(lib, "user32.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(lib, "comdlg32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "uxtheme.lib")

#define WM_APP_LOG   (WM_APP + 1)
#define WM_APP_STATE (WM_APP + 2)

#define ID_EDIT_TARGET   101
#define ID_BTN_BROWSE_T  102
#define ID_LBL_HINT      103
#define ID_EDIT_ARGS     104
#define ID_EDIT_DLL      105
#define ID_BTN_BROWSE_D  106
#define ID_CHK_WATCH     107
#define ID_EDIT_POLL     108
#define ID_BTN_SCRIPTS   109
#define ID_BTN_SAVE      110
#define ID_BTN_START     111
#define ID_EDIT_PID      112
#define ID_BTN_ATTACH    113
#define ID_BTN_STOP      114
#define ID_LOG           115
#define ID_BTN_CLEAR     116
#define ID_LBL_LOG       117
#define ID_LBL_POLL      118
#define ID_LBL_PID       119

#define COL_BG      RGB(18, 22, 26)
#define COL_HEADER  RGB(25, 31, 38)
#define COL_SURFACE RGB(28, 35, 43)
#define COL_BORDER  RGB(46, 57, 69)
#define COL_TEXT    RGB(230, 237, 243)
#define COL_MUTED   RGB(139, 152, 165)
#define COL_ACCENT  RGB(45, 212, 191)
#define COL_OK      RGB(74, 222, 128)
#define COL_WARN    RGB(251, 191, 36)
#define COL_ERR     RGB(251, 113, 133)
#define COL_INFO    RGB(125, 211, 252)

static HWND g_hwnd = NULL;
static HWND g_hLog = NULL;
static HWND g_hTarget = NULL;
static HWND g_hArgs = NULL;
static HWND g_hDll = NULL;
static HWND g_hWatch = NULL;
static HWND g_hPoll = NULL;
static HWND g_hPid = NULL;
static HWND g_hHint = NULL;
static HWND g_hBtnStart = NULL;
static HWND g_hBtnStop = NULL;
static HWND g_hBtnAttach = NULL;

static HFONT g_fontUI = NULL;
static HFONT g_fontTitle = NULL;
static HFONT g_fontSmall = NULL;
static HFONT g_fontBtn = NULL;
static HBRUSH g_brushBg = NULL;
static HBRUSH g_brushHeader = NULL;
static HBRUSH g_brushAccent = NULL;
static HBRUSH g_brushSurface = NULL;

static HANDLE g_hStopEvent = NULL;
static HANDLE g_hWorker = NULL;
static volatile BOOL g_running = FALSE;
static int g_status = 0; /* 0=就绪 1=运行中 2=已停止 */
static int g_hint_state = 0; /* 0=未填 1=正常 2=错误 */

typedef struct {
    wchar_t target[4096];
    wchar_t args[2048];
    wchar_t dll[4096];
    int watch;
    int poll_ms;
    DWORD attach_pid; /* 0 = 启动模式 */
} LaunchConfig;

static HWND add_ctrl(HWND parent, const wchar_t *cls, const wchar_t *text,
                     DWORD style, int id, HFONT font) {
    HWND h = CreateWindowExW(0, cls, text, style | WS_CHILD | WS_VISIBLE,
                             0, 0, 100, 24, parent, (HMENU)(INT_PTR)id,
                             (HINSTANCE)GetWindowLongPtrW(parent, GWLP_HINSTANCE), NULL);
    if (h) {
        SetWindowTheme(h, L"DarkMode_Explorer", NULL);
        if (font) SendMessageW(h, WM_SETFONT, (WPARAM)font, TRUE);
    }
    return h;
}

static void utf8_to_wide_buf(const char *src, wchar_t *dst, size_t cch) {
    wchar_t *w = loader_utf8_to_wide(src);
    if (w) {
        wcsncpy_s(dst, cch, w, _TRUNCATE);
        free(w);
    } else {
        dst[0] = L'\0';
    }
}

static void wide_to_utf8_buf(const wchar_t *src, char *dst, size_t cb) {
    int n = WideCharToMultiByte(CP_UTF8, 0, src, -1, NULL, 0, NULL, NULL);
    if (n <= 0 || (size_t)n > cb) { dst[0] = '\0'; return; }
    WideCharToMultiByte(CP_UTF8, 0, src, -1, dst, n, NULL, NULL);
}

static void gui_log(LogLevel level, const char *msg, void *user) {
    (void)user;
    time_t now = time(NULL);
    struct tm t;
    localtime_s(&t, &now);
    const wchar_t *tag = level == LOG_OK ? L"成功" : level == LOG_WARN ? L"警告"
                       : level == LOG_ERR ? L"错误" : L"信息";
    wchar_t *body = loader_utf8_to_wide(msg);
    if (!body) return;
    size_t cap = wcslen(body) + 128;
    wchar_t *line = (wchar_t *)calloc(cap, sizeof(wchar_t));
    if (line) {
        swprintf(line, cap, L"[%02d:%02d:%02d] [%s] %s",
                 t.tm_hour, t.tm_min, t.tm_sec, tag, body);
        PostMessageW(g_hwnd, WM_APP_LOG, (WPARAM)level, (LPARAM)line);
    }
    free(body);
}

static void append_log(LogLevel level, const wchar_t *line) {
    if (!g_hLog) return;
    int idx = (int)SendMessageW(g_hLog, LB_ADDSTRING, 0, (LPARAM)line);
    if (idx >= 0) {
        SendMessageW(g_hLog, LB_SETITEMDATA, (WPARAM)idx, (LPARAM)(int)level);
        int count = (int)SendMessageW(g_hLog, LB_GETCOUNT, 0, 0);
        SendMessageW(g_hLog, LB_SETCURSEL, (WPARAM)-1, 0);
        SendMessageW(g_hLog, LB_SETTOPINDEX, (WPARAM)(count > 8 ? count - 8 : 0), 0);
    }
}

static void refresh_target_hint(void) {
    wchar_t path[4096];
    GetWindowTextW(g_hTarget, path, 4096);
    if (!path[0]) {
        g_hint_state = 0;
        SetWindowTextW(g_hHint, L"请先选择要注入的 64 位程序（QQNT / Chrome / Edge 等），点击「浏览…」");
    } else if (!loader_file_exists(path)) {
        g_hint_state = 2;
        SetWindowTextW(g_hHint, L"× 找不到该文件，请检查路径是否正确");
    } else if (!loader_is_64bit_image(path)) {
        g_hint_state = 2;
        SetWindowTextW(g_hHint, L"× 这是 32 位程序，无法注入 64 位内核");
    } else {
        g_hint_state = 1;
        SetWindowTextW(g_hHint, L"✓ 已识别 64 位可执行文件，可以启动");
    }
    InvalidateRect(g_hwnd, NULL, FALSE);
}

static void set_running_ui(BOOL running) {
    g_running = running;
    EnableWindow(g_hBtnStart, !running);
    EnableWindow(g_hBtnAttach, !running);
    EnableWindow(g_hBtnStop, running);
    if (!running) g_status = 2;
    InvalidateRect(g_hwnd, NULL, FALSE);
}

static void load_config(void) {
    wchar_t path[MAX_PATH];
    loader_get_exe_dir(path, MAX_PATH);
    wcscat_s(path, MAX_PATH, L"\\config.ini");
    FILE *fp = _wfopen(path, L"r");
    if (!fp) return;
    char line[8192];
    while (fgets(line, sizeof(line), fp)) {
        char *p = line;
        while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') p++;
        if (!*p || *p == '#' || *p == ';' || *p == '[') continue;
        char *eq = strchr(p, '=');
        if (!eq) continue;
        *eq = '\0';
        char *key = p, *val = eq + 1;
        char *end = val + strlen(val);
        while (end > val && (end[-1] == ' ' || end[-1] == '\t' || end[-1] == '\r' || end[-1] == '\n')) end--;
        *end = '\0';
        if (strlen(val) >= 2 && val[0] == '"' && end[-1] == '"') {
            end[-1] = '\0';
            memmove(val, val + 1, strlen(val));
        }
        if (_stricmp(key, "target") == 0) {
            wchar_t w[4096]; utf8_to_wide_buf(val, w, 4096); SetWindowTextW(g_hTarget, w);
        } else if (_stricmp(key, "args") == 0) {
            wchar_t w[2048]; utf8_to_wide_buf(val, w, 2048); SetWindowTextW(g_hArgs, w);
        } else if (_stricmp(key, "dll") == 0 && val[0]) {
            wchar_t w[4096]; utf8_to_wide_buf(val, w, 4096); SetWindowTextW(g_hDll, w);
        } else if (_stricmp(key, "watch_children") == 0) {
            SendMessageW(g_hWatch, BM_SETCHECK, atoi(val) ? BST_CHECKED : BST_UNCHECKED, 0);
        } else if (_stricmp(key, "poll_ms") == 0) {
            wchar_t w[32]; swprintf(w, 32, L"%d", atoi(val)); SetWindowTextW(g_hPoll, w);
        }
    }
    fclose(fp);
}

static void save_config(void) {
    wchar_t path[MAX_PATH];
    loader_get_exe_dir(path, MAX_PATH);
    wcscat_s(path, MAX_PATH, L"\\config.ini");
    wchar_t wt[4096], wa[2048], wd[4096], wp[32];
    char t[8192], a[4096], d[8192], p[32];
    GetWindowTextW(g_hTarget, wt, 4096); wide_to_utf8_buf(wt, t, sizeof(t));
    GetWindowTextW(g_hArgs, wa, 2048); wide_to_utf8_buf(wa, a, sizeof(a));
    GetWindowTextW(g_hDll, wd, 4096); wide_to_utf8_buf(wd, d, sizeof(d));
    GetWindowTextW(g_hPoll, wp, 32); wide_to_utf8_buf(wp, p, sizeof(p));
    FILE *fp = _wfopen(path, L"w");
    if (!fp) return;
    fprintf(fp,
        "# Chromatic Cloud 启动器配置（UTF-8，由图形界面自动保存）\n"
        "# 修改后可直接运行 run.bat，或双击 chromatic-launcher.exe\n\n"
        "target=%s\n"
        "args=%s\n"
        "dll=%s\n"
        "watch_children=%d\n"
        "poll_ms=%s\n",
        t, a, d[0] ? d : "chromatic.dll",
        SendMessageW(g_hWatch, BM_GETCHECK, 0, 0) == BST_CHECKED ? 1 : 0,
        p[0] ? p : "15");
    fclose(fp);
}

static void read_config(LaunchConfig *cfg) {
    memset(cfg, 0, sizeof(*cfg));
    GetWindowTextW(g_hTarget, cfg->target, 4096);
    GetWindowTextW(g_hArgs, cfg->args, 2048);
    GetWindowTextW(g_hDll, cfg->dll, 4096);
    wchar_t wp[32];
    GetWindowTextW(g_hPoll, wp, 32);
    int poll = _wtoi(wp);
    cfg->poll_ms = (poll >= 1 && poll <= 1000) ? poll : 15;
    cfg->watch = (SendMessageW(g_hWatch, BM_GETCHECK, 0, 0) == BST_CHECKED) ? 1 : 0;
}

static wchar_t *pick_file(HWND hwnd, const wchar_t *title, const wchar_t *current) {
    wchar_t file[MAX_PATH];
    wcsncpy_s(file, MAX_PATH, current ? current : L"", _TRUNCATE);
    OPENFILENAMEW ofn;
    memset(&ofn, 0, sizeof(ofn));
    ofn.lStructSize = sizeof(ofn);
    ofn.hwndOwner = hwnd;
    ofn.lpstrFilter = L"可执行文件 (*.exe)\0*.exe\0动态链接库 (*.dll)\0*.dll\0所有文件 (*.*)\0*.*\0";
    ofn.lpstrFile = file;
    ofn.nMaxFile = MAX_PATH;
    ofn.lpstrTitle = title;
    ofn.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_EXPLORER;
    return GetOpenFileNameW(&ofn) ? _wcsdup(file) : NULL;
}

static void open_scripts_folder(void) {
    wchar_t target[4096], exe_dir[MAX_PATH], userprofile[MAX_PATH];
    GetWindowTextW(g_hTarget, target, 4096);
    if (!target[0]) {
        MessageBoxW(g_hwnd, L"请先选择目标程序，脚本目录按目标程序名区分。",
                    L"尚未选择目标", MB_OK | MB_ICONINFORMATION);
        SetFocus(g_hTarget);
        return;
    }
    wchar_t *slash = wcsrchr(target, L'\\');
    const wchar_t *fname = slash ? slash + 1 : target;
    DWORD n = GetEnvironmentVariableW(L"USERPROFILE", userprofile, MAX_PATH);
    if (!n || n >= MAX_PATH) return;
    swprintf(exe_dir, MAX_PATH, L"%s\\.chromatic\\%s\\scripts", userprofile, fname);
    CreateDirectoryW(exe_dir, NULL);
    append_log(LOG_INFO, L"已打开脚本目录：");
    append_log(LOG_INFO, exe_dir);
    ShellExecuteW(g_hwnd, L"open", exe_dir, NULL, NULL, SW_SHOWNORMAL);
}

static unsigned __stdcall worker_thread(void *param) {
    LaunchConfig *cfg = (LaunchConfig *)param;
    wchar_t exe_dir[MAX_PATH];
    loader_get_exe_dir(exe_dir, MAX_PATH);
    wchar_t *dll_path = _wcsdup(cfg->dll[0] ? cfg->dll : L"chromatic.dll");
    /* If relative DLL path, resolve against launcher directory */
    if (dll_path && dll_path[1] != L':' && dll_path[0] != L'\\') {
        wchar_t full[MAX_PATH];
        swprintf(full, MAX_PATH, L"%s\\%s", exe_dir, dll_path);
        free(dll_path);
        dll_path = _wcsdup(full);
    }
    if (!dll_path || !loader_file_exists(dll_path)) {
        loader_log(LOG_ERR, "找不到注入模块 chromatic.dll，请确认它与启动器在同一目录");
        free(dll_path);
        free(cfg);
        PostMessageW(g_hwnd, WM_APP_STATE, 0, 0);
        return 0;
    }
    loader_log(LOG_INFO, "注入模块：%ls", dll_path);

    BOOL ok = FALSE;
    PidSet set = {0};
    HANDLE hProcess = NULL, hThread = NULL;

    if (cfg->attach_pid) {
        loader_log(LOG_INFO, "附加模式：PID %lu（子进程监视：%ls）",
                   cfg->attach_pid, cfg->watch ? L"开启" : L"关闭");
        ok = loader_inject_dll(cfg->attach_pid, dll_path, FALSE);
        pidset_add(&set, cfg->attach_pid);
        if (ok && cfg->watch) {
            loader_log(LOG_INFO, "开始监视子进程，间隔 %d 毫秒……", cfg->poll_ms);
            while (WaitForSingleObject(g_hStopEvent, (DWORD)cfg->poll_ms) == WAIT_TIMEOUT) {
                loader_scan_children(NULL, dll_path, &set);
            }
            loader_log(LOG_INFO, "已停止监视子进程（目标程序继续运行）");
        }
    } else {
        wchar_t target_dir[MAX_PATH];
        wcscpy_s(target_dir, MAX_PATH, cfg->target);
        wchar_t *slash = wcsrchr(target_dir, L'\\');
        if (slash) *slash = L'\0';

        /* cfg->args is wide already; build command line directly */
        DWORD cmd_len = (DWORD)wcslen(cfg->target) + (DWORD)wcslen(cfg->args) + 16;
        wchar_t *cmdline = (wchar_t *)calloc(cmd_len, sizeof(wchar_t));
        if (cmdline) {
            swprintf(cmdline, cmd_len, L"\"%s\"%s%s", cfg->target,
                     cfg->args[0] ? L" " : L"", cfg->args);
        }
        STARTUPINFOW si;
        PROCESS_INFORMATION pi;
        memset(&si, 0, sizeof(si));
        memset(&pi, 0, sizeof(pi));
        si.cb = sizeof(si);

        loader_log(LOG_INFO, "正在启动：%ls", cfg->target);
        if (cmdline && CreateProcessW(cfg->target, cmdline, NULL, NULL, FALSE,
                                      CREATE_SUSPENDED, NULL, target_dir, &si, &pi)) {
            hProcess = pi.hProcess;
            hThread = pi.hThread;
            loader_log(LOG_INFO, "目标进程 %lu 已挂起，准备注入……", pi.dwProcessId);
            ok = loader_inject_dll(pi.dwProcessId, dll_path, FALSE);
            if (ResumeThread(pi.hThread) == (DWORD)-1)
                loader_log(LOG_ERR, "恢复目标进程失败（错误码 %lu）", GetLastError());
            pidset_add(&set, pi.dwProcessId);

            if (ok && cfg->watch) {
                loader_log(LOG_INFO, "开始监视子进程，间隔 %d 毫秒……", cfg->poll_ms);
                BOOL root_exited = FALSE;
                DWORD root_exit_tick = 0;
                while (1) {
                    DWORD wres = root_exited ? WAIT_TIMEOUT
                                 : WaitForSingleObject(g_hStopEvent, (DWORD)cfg->poll_ms);
                    if (wres == WAIT_OBJECT_0) {
                        loader_log(LOG_INFO, "已手动停止监视（目标程序继续运行）");
                        break;
                    }
                    if (!root_exited && WaitForSingleObject(hProcess, 0) == WAIT_OBJECT_0) {
                        root_exited = TRUE;
                        root_exit_tick = GetTickCount();
                        loader_log(LOG_INFO, "主进程 %lu 已退出，继续短暂监视子进程", pi.dwProcessId);
                    }
                    loader_scan_children(cfg->target, dll_path, &set);
                    if (root_exited) {
                        DWORD elapsed = GetTickCount() - root_exit_tick;
                        BOOL child_alive = FALSE;
                        for (size_t i = 1; i < set.count; i++) {
                            if (loader_process_alive(set.items[i])) { child_alive = TRUE; break; }
                        }
                        if ((!child_alive && elapsed > 3000) || elapsed > 15000) {
                            loader_log(LOG_INFO, "监视结束（主进程已退出，子进程已稳定）");
                            break;
                        }
                    }
                }
            } else if (!ok) {
                loader_log(LOG_ERR, "首次注入失败；如为安全软件拦截，请在火绒/Defender 中放行启动器与 chromatic.dll");
            }
        } else {
            loader_log(LOG_ERR, "启动目标失败（错误码 %lu）", GetLastError());
        }
        free(cmdline);
    }

    if (hThread) CloseHandle(hThread);
    if (hProcess) CloseHandle(hProcess);
    pidset_free(&set);
    free(dll_path);
    free(cfg);
    PostMessageW(g_hwnd, WM_APP_STATE, ok ? 1 : 0, 0);
    return 0;
}

static void start_worker(LaunchConfig *cfg) {
    if (g_hWorker) { CloseHandle(g_hWorker); g_hWorker = NULL; }
    ResetEvent(g_hStopEvent);
    g_status = 1;
    set_running_ui(TRUE);
    g_hWorker = (HANDLE)_beginthreadex(NULL, 0, worker_thread, cfg, 0, NULL);
    if (!g_hWorker) {
        loader_log(LOG_ERR, "无法创建工作线程");
        set_running_ui(FALSE);
    }
}

static void layout_controls(int w, int h) {
    const int m = 24;
    const int label_w = 84;
    const int field_x = m + label_w + 8;
    const int btn_w = 96;
    int row_y = 96;

    MoveWindow(g_hTarget, field_x, row_y, w - field_x - btn_w - 12 - m, 30, TRUE);
    MoveWindow(GetDlgItem(g_hwnd, ID_BTN_BROWSE_T), w - btn_w - m, row_y, btn_w, 30, TRUE);
    MoveWindow(g_hHint, field_x, row_y + 34, w - field_x - m, 20, TRUE);

    row_y = 162;
    MoveWindow(g_hArgs, field_x, row_y, w - field_x - m, 30, TRUE);

    row_y = 206;
    MoveWindow(g_hDll, field_x, row_y, w - field_x - btn_w - 12 - m, 30, TRUE);
    MoveWindow(GetDlgItem(g_hwnd, ID_BTN_BROWSE_D), w - btn_w - m, row_y, btn_w, 30, TRUE);

    row_y = 252;
    MoveWindow(g_hWatch, field_x, row_y, 150, 26, TRUE);
    MoveWindow(GetDlgItem(g_hwnd, ID_LBL_POLL), field_x + 158, row_y + 3, 86, 20, TRUE);
    MoveWindow(g_hPoll, field_x + 240, row_y, 62, 26, TRUE);
    MoveWindow(GetDlgItem(g_hwnd, ID_BTN_SCRIPTS), w - 220 - m, row_y, 104, 28, TRUE);
    MoveWindow(GetDlgItem(g_hwnd, ID_BTN_SAVE), w - 104 - m, row_y, 104, 28, TRUE);

    row_y = 296;
    MoveWindow(g_hBtnStart, m, row_y, 196, 40, TRUE);
    MoveWindow(GetDlgItem(g_hwnd, ID_LBL_PID), m + 212, row_y + 10, 42, 20, TRUE);
    MoveWindow(g_hPid, m + 258, row_y + 4, 82, 28, TRUE);
    MoveWindow(g_hBtnAttach, m + 348, row_y + 4, 116, 28, TRUE);
    MoveWindow(g_hBtnStop, w - 140 - m, row_y + 4, 140, 28, TRUE);

    row_y = 352;
    MoveWindow(GetDlgItem(g_hwnd, ID_LBL_LOG), m, row_y, w - 2 * m, 20, TRUE);
    MoveWindow(g_hLog, m, row_y + 24, w - 2 * m, h - row_y - 24 - 42, TRUE);
    MoveWindow(GetDlgItem(g_hwnd, ID_BTN_CLEAR), w - 92 - m, row_y, 92, 20, TRUE);
}

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
    case WM_CREATE: {
        g_hwnd = hwnd;
        HINSTANCE inst = (HINSTANCE)GetWindowLongPtrW(hwnd, GWLP_HINSTANCE);
        /* 左侧三个字段标签由 WM_PAINT 直接绘制 */
        g_hTarget = add_ctrl(hwnd, L"Edit", L"", WS_BORDER | ES_AUTOHSCROLL, ID_EDIT_TARGET, g_fontUI);
        add_ctrl(hwnd, L"Button", L"浏览…", BS_PUSHBUTTON, ID_BTN_BROWSE_T, g_fontUI);
        g_hHint = add_ctrl(hwnd, L"Static", L"", 0, ID_LBL_HINT, g_fontSmall);

        g_hArgs = add_ctrl(hwnd, L"Edit", L"", WS_BORDER | ES_AUTOHSCROLL, ID_EDIT_ARGS, g_fontUI);

        g_hDll = add_ctrl(hwnd, L"Edit", L"chromatic.dll", WS_BORDER | ES_AUTOHSCROLL, ID_EDIT_DLL, g_fontUI);
        add_ctrl(hwnd, L"Button", L"浏览…", BS_PUSHBUTTON, ID_BTN_BROWSE_D, g_fontUI);

        g_hWatch = add_ctrl(hwnd, L"Button", L"自动注入子进程", BS_AUTOCHECKBOX | BS_LEFT, ID_CHK_WATCH, g_fontUI);
        SendMessageW(g_hWatch, BM_SETCHECK, BST_CHECKED, 0);
        HWND hPollLbl = CreateWindowExW(0, L"Static", L"轮询间隔(ms)", WS_CHILD | WS_VISIBLE,
                        0, 0, 86, 20, hwnd, (HMENU)(INT_PTR)ID_LBL_POLL, inst, NULL);
        SendMessageW(hPollLbl, WM_SETFONT, (WPARAM)g_fontSmall, TRUE);
        g_hPoll = add_ctrl(hwnd, L"Edit", L"15", WS_BORDER | ES_NUMBER, ID_EDIT_POLL, g_fontUI);
        add_ctrl(hwnd, L"Button", L"打开脚本目录", BS_PUSHBUTTON, ID_BTN_SCRIPTS, g_fontUI);
        add_ctrl(hwnd, L"Button", L"保存配置", BS_PUSHBUTTON, ID_BTN_SAVE, g_fontUI);

        g_hBtnStart = add_ctrl(hwnd, L"Button", L"启动并注入", BS_OWNERDRAW, ID_BTN_START, g_fontBtn);
        HWND hPidLbl = CreateWindowExW(0, L"Static", L"PID", WS_CHILD | WS_VISIBLE,
                        0, 0, 42, 20, hwnd, (HMENU)(INT_PTR)ID_LBL_PID, inst, NULL);
        SendMessageW(hPidLbl, WM_SETFONT, (WPARAM)g_fontUI, TRUE);
        g_hPid = add_ctrl(hwnd, L"Edit", L"", WS_BORDER | ES_NUMBER | ES_AUTOHSCROLL, ID_EDIT_PID, g_fontUI);
        g_hBtnAttach = add_ctrl(hwnd, L"Button", L"附加到进程", BS_PUSHBUTTON, ID_BTN_ATTACH, g_fontUI);
        g_hBtnStop = add_ctrl(hwnd, L"Button", L"停止监视", BS_PUSHBUTTON, ID_BTN_STOP, g_fontUI);
        EnableWindow(g_hBtnStop, FALSE);

        HWND hLogLbl = CreateWindowExW(0, L"Static", L"运行日志", WS_CHILD | WS_VISIBLE,
                        0, 0, 200, 20, hwnd, (HMENU)(INT_PTR)ID_LBL_LOG, inst, NULL);
        SendMessageW(hLogLbl, WM_SETFONT, (WPARAM)g_fontUI, TRUE);
        add_ctrl(hwnd, L"Button", L"清空日志", BS_PUSHBUTTON, ID_BTN_CLEAR, g_fontSmall);
        g_hLog = add_ctrl(hwnd, L"ListBox", L"",
                          WS_BORDER | LBS_OWNERDRAWFIXED | LBS_HASSTRINGS |
                          LBS_NOINTEGRALHEIGHT | WS_VSCROLL | WS_TABSTOP,
                          ID_LOG, g_fontSmall);
        SendMessageW(g_hLog, LB_SETITEMHEIGHT, 0, 22);

        RECT rc;
        GetClientRect(hwnd, &rc);
        layout_controls(rc.right, rc.bottom);
        load_config();
        refresh_target_hint();
        append_log(LOG_INFO, L"chromatic 启动器已就绪。选择目标程序后点击「启动并注入」即可。");
        append_log(LOG_INFO, L"提示：脚本放在 %USERPROFILE%\\.chromatic\\<目标exe名>\\scripts 目录，自动热加载。");
        return 0;
    }
    case WM_SIZE:
        layout_controls(LOWORD(lParam), HIWORD(lParam));
        return 0;
    case WM_PAINT: {
        PAINTSTRUCT ps;
        HDC hdc = BeginPaint(hwnd, &ps);
        RECT rc, r;
        GetClientRect(hwnd, &rc);
        FillRect(hdc, &rc, g_brushBg);
        r.left = 0; r.top = 0; r.right = rc.right; r.bottom = 78;
        FillRect(hdc, &r, g_brushHeader);
        r.top = 76; r.bottom = 78;
        FillRect(hdc, &r, g_brushAccent);

        SetBkMode(hdc, TRANSPARENT);
        SelectObject(hdc, g_fontTitle);
        SetTextColor(hdc, COL_TEXT);
        r.left = 24; r.top = 12; r.right = rc.right - 180; r.bottom = 44;
        DrawTextW(hdc, L"chromatic 启动器", -1, &r, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
        SelectObject(hdc, g_fontSmall);
        SetTextColor(hdc, COL_MUTED);
        r.top = 44; r.bottom = 72;
        DrawTextW(hdc, L"通用 Chromium / V8 注入内核 · 中文图形界面", -1, &r,
                  DT_LEFT | DT_VCENTER | DT_SINGLELINE);

        const wchar_t *badge = g_status == 1 ? L"●  监视中" : g_status == 2 ? L"●  已停止" : L"●  就绪";
        COLORREF badge_col = g_status == 1 ? COL_OK : g_status == 2 ? COL_WARN : COL_INFO;
        r.left = rc.right - 150; r.right = rc.right - 24; r.top = 24; r.bottom = 54;
        HBRUSH br = CreateSolidBrush(COL_SURFACE);
        HBRUSH oldb = (HBRUSH)SelectObject(hdc, br);
        RoundRect(hdc, r.left, r.top, r.right, r.bottom, 12, 12);
        SelectObject(hdc, oldb);
        DeleteObject(br);
        SetTextColor(hdc, badge_col);
        DrawTextW(hdc, badge, -1, &r, DT_CENTER | DT_VCENTER | DT_SINGLELINE);

        /* Section labels (dark background) */
        SetTextColor(hdc, COL_MUTED);
        SelectObject(hdc, g_fontUI);
        r.left = 24; r.right = 108; r.top = 96; r.bottom = 126;
        DrawTextW(hdc, L"目标程序", -1, &r, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
        r.top = 162; r.bottom = 192;
        DrawTextW(hdc, L"启动参数", -1, &r, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
        r.top = 206; r.bottom = 236;
        DrawTextW(hdc, L"注入模块", -1, &r, DT_LEFT | DT_VCENTER | DT_SINGLELINE);

        /* Status strip */
        r.left = 0; r.right = rc.right; r.top = rc.bottom - 30; r.bottom = rc.bottom;
        FillRect(hdc, &r, g_brushHeader);
        SetTextColor(hdc, COL_MUTED);
        SelectObject(hdc, g_fontSmall);
        r.left = 24; r.right = rc.right - 24;
        DrawTextW(hdc, L"MSVC x64 · 静态运行库 · 支持 QQNT / Chrome / Edge 等 Chromium 内核程序",
                  -1, &r, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
        EndPaint(hwnd, &ps);
        return 0;
    }
    case WM_CTLCOLORSTATIC: {
        HDC hdc = (HDC)wParam;
        HWND child = (HWND)lParam;
        SetBkMode(hdc, TRANSPARENT);
        if (child == g_hHint) {
            SetTextColor(hdc, g_hint_state == 1 ? COL_OK : g_hint_state == 2 ? COL_ERR : COL_MUTED);
        } else {
            SetTextColor(hdc, COL_TEXT);
        }
        return (LRESULT)g_brushBg;
    }
    case WM_CTLCOLOREDIT:
    case WM_CTLCOLORLISTBOX: {
        HDC hdc = (HDC)wParam;
        SetBkColor(hdc, COL_SURFACE);
        SetTextColor(hdc, COL_TEXT);
        return (LRESULT)g_brushSurface;
    }
    case WM_DRAWITEM: {
        DRAWITEMSTRUCT *di = (DRAWITEMSTRUCT *)lParam;
        if (di->CtlID == ID_BTN_START) {
            HDC hdc = di->hDC;
            RECT r = di->rcItem;
            BOOL dis = (di->itemState & ODS_DISABLED) != 0;
            HBRUSH br = CreateSolidBrush(dis ? RGB(45, 54, 60) : COL_ACCENT);
            HBRUSH oldb = (HBRUSH)SelectObject(hdc, br);
            RoundRect(hdc, r.left, r.top, r.right, r.bottom, 14, 14);
            SelectObject(hdc, oldb);
            DeleteObject(br);
            SetBkMode(hdc, TRANSPARENT);
            SetTextColor(hdc, dis ? COL_MUTED : RGB(8, 20, 22));
            HFONT old = (HFONT)SelectObject(hdc, g_fontBtn);
            DrawTextW(hdc, L"启动并注入", -1, &r, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
            SelectObject(hdc, old);
            return TRUE;
        }
        if (di->CtlID == ID_LOG) {
            HDC hdc = di->hDC;
            RECT r = di->rcItem;
            COLORREF bg = (di->itemState & ODS_SELECTED) ? RGB(38, 50, 60) : COL_SURFACE;
            HBRUSH br = CreateSolidBrush(bg);
            FillRect(hdc, &r, br);
            DeleteObject(br);
            wchar_t buf[2048];
            if (SendMessageW(di->hwndItem, LB_GETTEXT, di->itemID, (LPARAM)buf) != LB_ERR) {
                int level = (int)di->itemData;
                COLORREF col = level == LOG_OK ? COL_OK : level == LOG_WARN ? COL_WARN
                             : level == LOG_ERR ? COL_ERR : COL_INFO;
                SetBkMode(hdc, TRANSPARENT);
                SetTextColor(hdc, col);
                HFONT old = (HFONT)SelectObject(hdc, g_fontSmall);
                r.left += 8;
                DrawTextW(hdc, buf, -1, &r, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
                SelectObject(hdc, old);
            }
            return TRUE;
        }
        return FALSE;
    }
    case WM_COMMAND: {
        int id = LOWORD(wParam);
        int code = HIWORD(wParam);
        if (code == EN_CHANGE && id == ID_EDIT_TARGET) { refresh_target_hint(); return 0; }
        switch (id) {
        case ID_BTN_BROWSE_T: {
            wchar_t cur[4096]; GetWindowTextW(g_hTarget, cur, 4096);
            wchar_t *p = pick_file(hwnd, L"选择目标程序（.exe）", cur);
            if (p) { SetWindowTextW(g_hTarget, p); free(p); refresh_target_hint(); save_config(); }
            return 0;
        }
        case ID_BTN_BROWSE_D: {
            wchar_t cur[4096]; GetWindowTextW(g_hDll, cur, 4096);
            wchar_t *p = pick_file(hwnd, L"选择注入模块（.dll）", cur);
            if (p) { SetWindowTextW(g_hDll, p); free(p); save_config(); }
            return 0;
        }
        case ID_BTN_SAVE:
            save_config();
            append_log(LOG_OK, L"配置已保存到 config.ini");
            return 0;
        case ID_BTN_SCRIPTS:
            open_scripts_folder();
            return 0;
        case ID_BTN_CLEAR:
            SendMessageW(g_hLog, LB_RESETCONTENT, 0, 0);
            return 0;
        case ID_BTN_START: {
            if (g_running) return 0;
            LaunchConfig *cfg = (LaunchConfig *)calloc(1, sizeof(LaunchConfig));
            if (!cfg) return 0;
            read_config(cfg);
            if (!cfg->target[0]) {
                MessageBoxW(hwnd, L"还没有选择目标程序。\n\n请点击「浏览…」选择 QQNT / Chrome / Edge 等程序，再点「启动并注入」。",
                            L"请先选择目标程序", MB_OK | MB_ICONINFORMATION);
                free(cfg);
                SetFocus(g_hTarget);
                return 0;
            }
            if (!loader_file_exists(cfg->target)) {
                wchar_t buf[4300];
                swprintf(buf, 4300, L"找不到目标程序：\n%s\n\n请点击「浏览…」重新选择。", cfg->target);
                MessageBoxW(hwnd, buf, L"路径无效", MB_OK | MB_ICONERROR);
                append_log(LOG_ERR, L"找不到目标程序，请检查路径");
                free(cfg);
                return 0;
            }
            if (!loader_is_64bit_image(cfg->target)) {
                MessageBoxW(hwnd, L"该程序是 32 位，无法注入 64 位 chromatic.dll。",
                            L"位数不匹配", MB_OK | MB_ICONERROR);
                free(cfg);
                return 0;
            }
            save_config();
            start_worker(cfg);
            return 0;
        }
        case ID_BTN_ATTACH: {
            if (g_running) return 0;
            wchar_t wp[32];
            GetWindowTextW(g_hPid, wp, 32);
            DWORD pid = (DWORD)_wtoi(wp);
            if (!pid) {
                MessageBoxW(hwnd, L"请在 PID 输入框中填写要附加的进程编号。",
                            L"未填写 PID", MB_OK | MB_ICONINFORMATION);
                SetFocus(g_hPid);
                return 0;
            }
            LaunchConfig *cfg = (LaunchConfig *)calloc(1, sizeof(LaunchConfig));
            if (!cfg) return 0;
            read_config(cfg);
            cfg->attach_pid = pid;
            save_config();
            start_worker(cfg);
            return 0;
        }
        case ID_BTN_STOP:
            if (g_running) {
                SetEvent(g_hStopEvent);
                append_log(LOG_INFO, L"正在停止子进程监视……");
            }
            return 0;
        }
        return 0;
    }
    case WM_APP_LOG: {
        wchar_t *line = (wchar_t *)lParam;
        append_log((LogLevel)wParam, line);
        free(line);
        return 0;
    }
    case WM_APP_STATE: {
        set_running_ui(FALSE);
        append_log(wParam ? LOG_OK : LOG_WARN,
                   wParam ? L"任务完成。" : L"任务未成功完成，请查看上方红色错误提示。");
        return 0;
    }
    case WM_CLOSE: {
        if (g_running && g_hWorker) {
            SetEvent(g_hStopEvent);
            WaitForSingleObject(g_hWorker, 3000);
        }
        save_config();
        DestroyWindow(hwnd);
        return 0;
    }
    case WM_DESTROY:
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE hPrev, PWSTR lpCmdLine, int nCmdShow) {
    (void)hPrev; (void)lpCmdLine;
    setlocale(LC_ALL, ".UTF8");
    loader_set_log(gui_log, NULL);

    /* DPI awareness */
    HMODULE user32 = GetModuleHandleW(L"user32.dll");
    typedef BOOL (WINAPI *FN_SetDpiCtx)(DPI_AWARENESS_CONTEXT);
    FN_SetDpiCtx set_dpi = user32 ? (FN_SetDpiCtx)(void *)GetProcAddress(user32, "SetProcessDpiAwarenessContext") : NULL;
    if (set_dpi) set_dpi(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    else SetProcessDPIAware();

    g_hStopEvent = CreateEventW(NULL, TRUE, FALSE, NULL);
    g_brushBg = CreateSolidBrush(COL_BG);
    g_brushHeader = CreateSolidBrush(COL_HEADER);
    g_brushAccent = CreateSolidBrush(COL_ACCENT);
    g_brushSurface = CreateSolidBrush(COL_SURFACE);
    g_fontUI = CreateFontW(-13, 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET,
                           OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                           DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei UI");
    g_fontSmall = CreateFontW(-11, 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET,
                              OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                              DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei UI");
    g_fontTitle = CreateFontW(-22, 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET,
                              OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                              DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei UI");
    g_fontBtn = CreateFontW(-14, 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET,
                            OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                            DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei UI");

    WNDCLASSW wc;
    memset(&wc, 0, sizeof(wc));
    wc.lpfnWndProc = WndProc;
    wc.hInstance = hInst;
    wc.hIcon = LoadIconW(hInst, MAKEINTRESOURCEW(1));
    wc.hCursor = LoadCursorW(NULL, IDC_ARROW);
    wc.hbrBackground = g_brushBg;
    wc.lpszClassName = L"ChromaticLauncherGUI";
    if (!RegisterClassW(&wc)) return 1;

    int sw = GetSystemMetrics(SM_CXSCREEN), sh = GetSystemMetrics(SM_CYSCREEN);
    int ww = 900, wh = 640;
    int x = (sw - ww) / 2, y = (sh - wh) / 2;
    HWND hwnd = CreateWindowExW(0, wc.lpszClassName, L"Chromatic Cloud 启动器",
                                WS_OVERLAPPEDWINDOW, x, y, ww, wh,
                                NULL, NULL, hInst, NULL);
    if (!hwnd) return 1;
    ShowWindow(hwnd, nCmdShow);
    UpdateWindow(hwnd);

    MSG msg;
    while (GetMessageW(&msg, NULL, 0, 0)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    return (int)msg.wParam;
}
