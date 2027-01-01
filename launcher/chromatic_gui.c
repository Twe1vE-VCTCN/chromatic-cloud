/*
 * chromatic_gui.c - Chromatic Cloud 启动器（Win32 自绘界面）
 *
 * 视觉规则见仓库根目录 DESIGN.md：近黑底、细线分组、唯一珍珠色主按钮，
 * 颜色只表示状态（就绪 / 监视中 / 已停止）与日志级别。
 * 编译（MSVC x64）：见 build_loader.bat
 */
#include "loader_core.h"
#include <commdlg.h>
#include <commctrl.h>
#include <shellapi.h>
#include <uxtheme.h>
#include <process.h>
#include <locale.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <tlhelp32.h>

#pragma comment(lib, "user32.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(lib, "comdlg32.lib")
#pragma comment(lib, "comctl32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "uxtheme.lib")
#pragma comment(lib, "advapi32.lib")

#define WM_APP_LOG   (WM_APP + 1)
#define WM_APP_STATE (WM_APP + 2)

typedef struct {
    wchar_t target[4096];
    wchar_t args[2048];
    wchar_t dll[4096];
    int watch;
    int poll_ms;
    DWORD attach_pid; /* 0 = 启动模式 */
} LaunchConfig;

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam);
static void start_worker(LaunchConfig *cfg);

#define ID_EDIT_TARGET   101
#define ID_BTN_BROWSE_T  102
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

/* ---- tokens (DESIGN.md) ---- */
#define COL_GROUND     RGB(8, 10, 13)
#define COL_SURFACE    RGB(15, 18, 23)
#define COL_WELL       RGB(21, 26, 33)
#define COL_HAIRLINE   RGB(34, 38, 46)
#define COL_HAIRLINE_2 RGB(54, 59, 69)
#define COL_INK        RGB(243, 245, 248)
#define COL_INK_2      RGB(163, 168, 177)
#define COL_INK_3      RGB(110, 114, 122)
#define COL_PEARL      RGB(243, 245, 248)
#define COL_PEARL_DOWN RGB(216, 220, 228)
#define COL_ON_PEARL   RGB(10, 12, 16)
#define COL_ROSE       RGB(245, 169, 184)
#define COL_AMBER      RGB(247, 210, 122)
#define COL_SKY        RGB(156, 201, 242)
#define COL_MINT       RGB(168, 224, 192)

/* button kinds */
#define BK_PRIMARY 0
#define BK_GHOST   1
#define BK_QUIET   2

typedef struct {
    HWND hwnd;
    const wchar_t *label;
    int kind;
    RECT rc;
} Btn;

static HWND g_hwnd = NULL;
static HWND g_hLog = NULL;
static HWND g_hTarget = NULL;
static HWND g_hArgs = NULL;
static HWND g_hDll = NULL;
static HWND g_hWatch = NULL;
static HWND g_hPoll = NULL;
static HWND g_hPid = NULL;
static HWND g_hBtnStart = NULL;
static HWND g_hBtnStop = NULL;
static HWND g_hBtnAttach = NULL;

static HFONT g_fontTitle = NULL;
static HFONT g_fontSection = NULL;
static HFONT g_fontUI = NULL;
static HFONT g_fontMeta = NULL;
static HFONT g_fontMono = NULL;
static HFONT g_fontBtn = NULL;

static HBRUSH g_brushGround = NULL;
static HBRUSH g_brushWell = NULL;
static HBRUSH g_brushSurface = NULL;

static HANDLE g_hStopEvent = NULL;
static HANDLE g_hWorker = NULL;
static volatile BOOL g_running = FALSE;
static int g_status = 0;      /* 0=就绪 1=监视中 2=已停止 */
static int g_hint_state = 0;  /* 0=未填 1=正常 2=错误 */
static BOOL g_watch = TRUE;
static int g_focus_id = 0;

/* 一键模式：无窗口后台注入。--gui 显示完整界面。 */
static BOOL g_silent = FALSE;

static float g_scale = 1.0f;

/* painted rects, filled by layout() */
static RECT g_rcGroupA, g_rcGroupB, g_rcGroupC, g_rcGroupLog;
static RECT g_rcTarget, g_rcArgs, g_rcDll, g_rcPoll, g_rcPid;
static RECT g_rcHint, g_rcStatus, g_rcWatch;

static Btn g_btnBrowseT, g_btnBrowseD, g_btnScripts, g_btnSave;
static Btn g_btnStart, g_btnAttach, g_btnStop, g_btnClear;

static int S(int v) { return (int)(v * g_scale + 0.5f); }

static void fill_round(HDC hdc, RECT r, int radius, COLORREF fill) {
    HBRUSH br = CreateSolidBrush(fill);
    HBRUSH old = (HBRUSH)SelectObject(hdc, br);
    HPEN pen = CreatePen(PS_SOLID, 1, fill);
    HPEN oldp = (HPEN)SelectObject(hdc, pen);
    RoundRect(hdc, r.left, r.top, r.right, r.bottom, radius * 2, radius * 2);
    SelectObject(hdc, oldp);
    SelectObject(hdc, old);
    DeleteObject(pen);
    DeleteObject(br);
}

static void stroke_round(HDC hdc, RECT r, int radius, COLORREF color, int width) {
    HPEN pen = CreatePen(PS_SOLID, width, color);
    HPEN oldp = (HPEN)SelectObject(hdc, pen);
    HBRUSH oldb = (HBRUSH)SelectObject(hdc, GetStockObject(NULL_BRUSH));
    RoundRect(hdc, r.left, r.top, r.right, r.bottom, radius * 2, radius * 2);
    SelectObject(hdc, oldb);
    SelectObject(hdc, oldp);
    DeleteObject(pen);
}

static void draw_text(HDC hdc, const wchar_t *s, RECT r, HFONT font, COLORREF color, UINT fmt) {
    HFONT old = (HFONT)SelectObject(hdc, font);
    SetBkMode(hdc, TRANSPARENT);
    SetTextColor(hdc, color);
    DrawTextW(hdc, s, -1, &r, fmt);
    SelectObject(hdc, old);
}

/* ---------- logging ---------- */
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
    WideCharToMultiByte(CP_UTF8, 0, src, -1, dst, cb, NULL, NULL);
}

/* 一键模式下窗口隐藏，日志同时落到 exe 目录下的 log 文件，便于排障。 */
static void silent_file_log(const wchar_t *line) {
    wchar_t path[MAX_PATH];
    loader_get_exe_dir(path, MAX_PATH);
    wcscat_s(path, MAX_PATH, L"\\chromatic-launcher.log");
    /* 超过 2MB 就重开，避免无限增长 */
    WIN32_FILE_ATTRIBUTE_DATA fa;
    if (GetFileAttributesExW(path, GetFileExInfoStandard, &fa) &&
        fa.nFileSizeHigh == 0 && fa.nFileSizeLow > 2u * 1024 * 1024) {
        _wremove(path);
    }
    FILE *fp = _wfopen(path, L"a, ccs=UTF-8");
    if (!fp) return;
    fwprintf(fp, L"%s\n", line);
    fclose(fp);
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
    size_t cap = wcslen(body) + 160;
    wchar_t *line = (wchar_t *)calloc(cap, sizeof(wchar_t));
    if (line) {
        swprintf(line, cap, L"%02d:%02d:%02d  %s  %s",
                 t.tm_hour, t.tm_min, t.tm_sec, tag, body);
        if (g_silent) silent_file_log(line);
        else PostMessageW(g_hwnd, WM_APP_LOG, (WPARAM)level, (LPARAM)line);
    }
    free(line);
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
    } else if (!loader_file_exists(path)) {
        g_hint_state = 2;
    } else if (!loader_is_64bit_image(path)) {
        g_hint_state = 2;
    } else {
        g_hint_state = 1;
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

/* ---------- config ---------- */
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
            g_watch = atoi(val) ? TRUE : FALSE;
        } else if (_stricmp(key, "poll_ms") == 0) {
            wchar_t w[32]; swprintf(w, 32, L"%d", atoi(val)); SetWindowTextW(g_hPoll, w);
        }
    }
    fclose(fp);
}

/* One-click mode has no GUI controls; read args/watch/poll from config.ini. */
static void read_one_click_options(wchar_t *args, size_t args_sz,
                                   BOOL *watch, int *poll_ms) {
    wchar_t path[MAX_PATH];
    loader_get_exe_dir(path, MAX_PATH);
    wcscat_s(path, MAX_PATH, L"\\config.ini");
    FILE *fp = _wfopen(path, L"r");
    if (!fp) return;
    char line[4096];
    while (fgets(line, sizeof(line), fp)) {
        char *p = line;
        while (*p == ' ' || *p == '\t') p++;
        char *eq = strchr(p, '=');
        if (!eq) continue;
        *eq = '\0';
        char *val = eq + 1;
        char *end = val + strlen(val);
        while (end > val && (end[-1] == ' ' || end[-1] == '\t' ||
                             end[-1] == '\r' || end[-1] == '\n')) end--;
        *end = '\0';
        if (strlen(val) >= 2 && val[0] == '"' && end[-1] == '"') {
            end[-1] = '\0';
            memmove(val, val + 1, strlen(val));
        }
        if (_stricmp(p, "args") == 0) {
            wchar_t w[2048];
            utf8_to_wide_buf(val, w, 2048);
            wcsncpy_s(args, args_sz, w, _TRUNCATE);
        } else if (_stricmp(p, "watch_children") == 0) {
            *watch = atoi(val) ? TRUE : FALSE;
        } else if (_stricmp(p, "poll_ms") == 0) {
            int n = atoi(val);
            if (n >= 5 && n <= 500) *poll_ms = n;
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
        g_watch ? 1 : 0,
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
    cfg->watch = g_watch ? 1 : 0;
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

/* ---------- 一键模式：自动定位网易云音乐 ---------- */

/* 找出已在运行的 cloudmusic.exe 主实例（父进程不是 cloudmusic.exe 的那个）。 */
static BOOL find_running_instance(DWORD *pid_out, wchar_t *img_out, DWORD cch) {
    HANDLE hSnap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (hSnap == INVALID_HANDLE_VALUE) return FALSE;
    PROCESSENTRY32W pe;
    pe.dwSize = sizeof(pe);
    /* 第一遍：pid -> (父pid, exe名)；第二遍：匹配目标 exe 且父进程不是同名 exe */
    typedef struct { DWORD pid, ppid; wchar_t name[MAX_PATH]; } SnapEnt;
    SnapEnt *ents = NULL;
    int count = 0, cap = 256;
    ents = (SnapEnt *)calloc((size_t)cap, sizeof(SnapEnt));
    if (!ents) { CloseHandle(hSnap); return FALSE; }
    if (Process32FirstW(hSnap, &pe)) {
        do {
            if (count == cap) {
                int nc = cap * 2;
                SnapEnt *tmp = (SnapEnt *)realloc(ents, (size_t)nc * sizeof(SnapEnt));
                if (!tmp) break;
                ents = tmp; cap = nc;
            }
            ents[count].pid = pe.th32ProcessID;
            ents[count].ppid = pe.th32ParentProcessID;
            wcsncpy_s(ents[count].name, MAX_PATH, pe.szExeFile, _TRUNCATE);
            count++;
        } while (Process32NextW(hSnap, &pe));
    }
    CloseHandle(hSnap);
    for (int i = 0; i < count; i++) {
        if (_wcsicmp(ents[i].name, L"cloudmusic.exe") != 0) continue;
        BOOL parent_is_same = FALSE;
        for (int j = 0; j < count; j++) {
            if (ents[j].pid == ents[i].ppid) {
                parent_is_same = _wcsicmp(ents[j].name, L"cloudmusic.exe") == 0;
                break;
            }
        }
        if (parent_is_same) continue; /* 渲染/工具子进程 */
        HANDLE ph = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, ents[i].pid);
        if (!ph) continue;
        DWORD n = cch;
        BOOL ok = QueryFullProcessImageNameW(ph, 0, img_out, &n);
        CloseHandle(ph);
        if (ok) { *pid_out = ents[i].pid; free(ents); return TRUE; }
    }
    free(ents);
    return FALSE;
}

static BOOL detect_from_registry(wchar_t *out, DWORD cch) {
    static const struct { HKEY root; const wchar_t *path; } spots[] = {
        { HKEY_CURRENT_USER,  L"Software\\NetEase\\CloudMusic" },
        { HKEY_LOCAL_MACHINE, L"Software\\NetEase\\CloudMusic" },
        { HKEY_LOCAL_MACHINE, L"Software\\WOW6432Node\\NetEase\\CloudMusic" },
    };
    for (size_t i = 0; i < sizeof(spots) / sizeof(spots[0]); i++) {
        HKEY h;
        if (RegOpenKeyExW(spots[i].root, spots[i].path, 0, KEY_READ, &h) != ERROR_SUCCESS) continue;
        wchar_t dir[MAX_PATH] = L"";
        DWORD size = sizeof(dir);
        LONG r = RegGetValueW(spots[i].root, spots[i].path, L"InstallDir", RRF_RT_REG_SZ, NULL, dir, &size);
        RegCloseKey(h);
        if (r != ERROR_SUCCESS || !dir[0]) continue;
        wchar_t *end = dir + wcslen(dir);
        while (end > dir && (end[-1] == L'\\' || end[-1] == L'/')) *--end = L'\0';
        swprintf(out, cch, L"%s\\cloudmusic.exe", dir);
        if (loader_file_exists(out)) return TRUE;
        /* InstallDir 可能指向版本子目录（如 3.1.46.205697），向上回退一级再试 */
        wchar_t *slash = wcsrchr(dir, L'\\');
        if (slash) {
            *slash = L'\0';
            swprintf(out, cch, L"%s\\cloudmusic.exe", dir);
            if (loader_file_exists(out)) return TRUE;
        }
    }
    return FALSE;
}

static BOOL detect_from_common_paths(wchar_t *out, DWORD cch) {
    static const wchar_t *rel[] = {
        L"NetEase\\CloudMusic\\cloudmusic.exe",
        L"NetEase\\网易云音乐\\cloudmusic.exe",
    };
    wchar_t base[MAX_PATH];
    static const char *envs[] = { "ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA", "ProgramW6432" };
    for (size_t e = 0; e < sizeof(envs) / sizeof(envs[0]); e++) {
        char v[MAX_PATH] = "";
        if (!GetEnvironmentVariableA(envs[e], v, MAX_PATH) || !v[0]) continue;
        wchar_t *wv = loader_utf8_to_wide(v);
        if (!wv) continue;
        for (size_t i = 0; i < sizeof(rel) / sizeof(rel[0]); i++) {
            swprintf(out, cch, L"%s\\%s", wv, rel[i]);
            if (loader_file_exists(out)) { free(wv); return TRUE; }
        }
        free(wv);
    }
    (void)base;
    return FALSE;
}

/* 依次尝试 config.ini / 运行实例 / 注册表 / 常见路径；全部失败返回 FALSE。 */
static BOOL auto_detect_target(wchar_t *out, DWORD cch, DWORD *running_pid) {
    wchar_t cfg[4096] = L"";
    {
        wchar_t path[MAX_PATH];
        loader_get_exe_dir(path, MAX_PATH);
        wcscat_s(path, MAX_PATH, L"\\config.ini");
        FILE *fp = _wfopen(path, L"r");
        if (fp) {
            char line[8192];
            while (fgets(line, sizeof(line), fp)) {
                char *p = line;
                while (*p == ' ' || *p == '\t') p++;
                if (_strnicmp(p, "target=", 7) == 0) {
                    char *v = p + 7, *e = v + strlen(v);
                    while (e > v && (e[-1] == '\r' || e[-1] == '\n' || e[-1] == ' ')) *--e = '\0';
                    if (strlen(v) >= 2 && v[0] == '"' && e[-1] == '"') { e[-1] = '\0'; v++; }
                    wchar_t w[4096];
                    utf8_to_wide_buf(v, w, 4096);
                    wcsncpy_s(cfg, 4096, w, _TRUNCATE);
                    break;
                }
            }
            fclose(fp);
        }
    }
    if (cfg[0] && loader_file_exists(cfg) && loader_is_64bit_image(cfg)) {
        wcsncpy_s(out, cch, cfg, _TRUNCATE);
        loader_log(LOG_INFO, "使用 config.ini 中的目标：%ls", out);
        return TRUE;
    }

    DWORD pid = 0;
    wchar_t img[MAX_PATH];
    if (find_running_instance(&pid, img, MAX_PATH) && loader_is_64bit_image(img)) {
        wcsncpy_s(out, cch, img, _TRUNCATE);
        *running_pid = pid;
        loader_log(LOG_INFO, "检测到正在运行的网易云音乐（PID %lu）：%ls", pid, out);
        return TRUE;
    }

    if (detect_from_registry(out, cch)) {
        loader_log(LOG_INFO, "从注册表定位到网易云音乐：%ls", out);
        return TRUE;
    }
    if (detect_from_common_paths(out, cch)) {
        loader_log(LOG_INFO, "从常见安装路径定位到网易云音乐：%ls", out);
        return TRUE;
    }
    return FALSE;
}

/* 弹提示框 + 文件选择对话框兜底；返回 TRUE 表示用户选好了有效路径。 */
static BOOL prompt_for_target(HWND owner, wchar_t *out, DWORD cch) {
    if (MessageBoxW(owner,
                    L"没有自动找到网易云音乐的安装路径。\n\n"
                    L"点击「确定」手动选择 cloudmusic.exe（选择后将记住，下次直接启动）；"
                    L"点击「取消」退出。",
                    L"Chromatic Cloud", MB_OKCANCEL | MB_ICONQUESTION) != IDOK)
        return FALSE;
    wchar_t *p = pick_file(owner, L"选择网易云音乐的 cloudmusic.exe", L"");
    if (!p) return FALSE;
    BOOL ok = FALSE;
    if (loader_file_exists(p)) {
        if (loader_is_64bit_image(p)) {
            wcsncpy_s(out, cch, p, _TRUNCATE);
            ok = TRUE;
        } else {
            MessageBoxW(owner, L"该程序是 32 位，无法注入 64 位 chromatic.dll。",
                        L"位数不匹配", MB_OK | MB_ICONERROR);
        }
    }
    free(p);
    if (ok) {
        /* 写回 config.ini（保留其它键，简单起见整体重写必要键） */
        wchar_t path[MAX_PATH];
        loader_get_exe_dir(path, MAX_PATH);
        wcscat_s(path, MAX_PATH, L"\\config.ini");
        char t[8192];
        wide_to_utf8_buf(out, t, sizeof(t));
        FILE *fp = _wfopen(path, L"w");
        if (fp) {
            fprintf(fp,
                "# Chromatic Cloud 启动器配置（UTF-8，由一键模式自动保存）\n"
                "# 双击 chromatic-launcher.exe 即自动定位并注入；--gui 打开完整界面\n\n"
                "target=%s\n"
                "args=\n"
                "dll=chromatic.dll\n"
                "watch_children=1\n"
                "poll_ms=15\n",
                t);
            fclose(fp);
        }
    }
    return ok;
}

/* 一键模式入口：探测 → （兜底弹框）→ 后台注入，worker 结束后自动退出。 */
static int one_click_run(HINSTANCE hInst, int nCmdShow) {
    /* 防双开：已在后台监视时再次双击直接退出 */
    HANDLE mutex = CreateMutexW(NULL, TRUE, L"Local\\ChromaticCloudLauncher");
    if (mutex && GetLastError() == ERROR_ALREADY_EXISTS) {
        CloseHandle(mutex);
        loader_log(LOG_WARN, "Chromatic Cloud 启动器已在运行，本次直接退出。");
        return 0;
    }
    wchar_t target[4096] = L"";
    DWORD running_pid = 0;
    if (!auto_detect_target(target, 4096, &running_pid) &&
        !prompt_for_target(NULL, target, 4096)) {
        loader_log(LOG_WARN, "未选择目标程序，退出。");
        return 2;
    }

    /* 隐藏窗口仅承载消息循环与日志转发 */
    WNDCLASSW wc;
    memset(&wc, 0, sizeof(wc));
    wc.lpfnWndProc = WndProc;
    wc.hInstance = hInst;
    wc.hIcon = LoadIconW(hInst, MAKEINTRESOURCEW(1));
    wc.hCursor = LoadCursorW(NULL, IDC_ARROW);
    wc.hbrBackground = g_brushGround;
    wc.lpszClassName = L"ChromaticLauncherSilent";
    if (!RegisterClassW(&wc)) return 1;
    g_silent = TRUE; /* WM_CREATE 同步发生，先置位让启动日志走文件 */
    HWND hwnd = CreateWindowExW(0, wc.lpszClassName, L"Chromatic Cloud",
                                WS_OVERLAPPEDWINDOW, 0, 0, 400, 300,
                                NULL, NULL, hInst, NULL);
    if (!hwnd) return 1;
    ShowWindow(hwnd, SW_HIDE);

    LaunchConfig *cfg = (LaunchConfig *)calloc(1, sizeof(LaunchConfig));
    if (!cfg) return 1;
    wcsncpy_s(cfg->target, 4096, target, _TRUNCATE);
    /* dll 取 exe 目录下的 chromatic.dll */
    {
        wchar_t exe_dir[MAX_PATH];
        loader_get_exe_dir(exe_dir, MAX_PATH);
        swprintf(cfg->dll, 4096, L"%s\\chromatic.dll", exe_dir);
    }
    cfg->watch = 1;
    cfg->poll_ms = 15;
    cfg->attach_pid = running_pid;
    read_one_click_options(cfg->args, 2048, &cfg->watch, &cfg->poll_ms);

    start_worker(cfg);
    /* 窗口保持隐藏；worker 结束时 WM_APP_STATE 会 PostQuitMessage 退出进程 */
    (void)nCmdShow;
    MSG msg;
    while (GetMessageW(&msg, NULL, 0, 0)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    return (int)msg.wParam;
}

static unsigned __stdcall worker_thread(void *param) {
    LaunchConfig *cfg = (LaunchConfig *)param;
    wchar_t exe_dir[MAX_PATH];
    loader_get_exe_dir(exe_dir, MAX_PATH);
    wchar_t *dll_path = _wcsdup(cfg->dll[0] ? cfg->dll : L"chromatic.dll");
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
        HANDLE hTarget = OpenProcess(SYNCHRONIZE, FALSE, cfg->attach_pid);
        if (ok && cfg->watch) {
            loader_log(LOG_INFO, "开始监视子进程，间隔 %d 毫秒……", cfg->poll_ms);
            BOOL root_exited = FALSE;
            DWORD root_exit_tick = 0;
            while (WaitForSingleObject(g_hStopEvent, (DWORD)cfg->poll_ms) == WAIT_TIMEOUT) {
                if (!root_exited && hTarget &&
                    WaitForSingleObject(hTarget, 0) == WAIT_OBJECT_0) {
                    root_exited = TRUE;
                    root_exit_tick = GetTickCount();
                    loader_log(LOG_INFO, "目标进程已退出，继续短暂监视子进程");
                }
                loader_scan_children(cfg->target[0] ? cfg->target : NULL, dll_path, &set);
                if (root_exited) {
                    DWORD elapsed = GetTickCount() - root_exit_tick;
                    BOOL child_alive = FALSE;
                    for (size_t i = 1; i < set.count; i++) {
                        if (loader_process_alive(set.items[i])) { child_alive = TRUE; break; }
                    }
                    if ((!child_alive && elapsed > 3000) || elapsed > 15000) break;
                }
            }
            loader_log(LOG_INFO, "已停止监视子进程（目标程序继续运行）");
        }
        if (hTarget) CloseHandle(hTarget);
    } else {
        wchar_t target_dir[MAX_PATH];
        wcscpy_s(target_dir, MAX_PATH, cfg->target);
        wchar_t *slash = wcsrchr(target_dir, L'\\');
        if (slash) *slash = L'\0';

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

/* ---------- layout ---------- */
static void place(HWND h, RECT r) {
    if (h) MoveWindow(h, r.left, r.top, r.right - r.left, r.bottom - r.top, TRUE);
}

static void layout(int w, int h) {
    const int m = S(28);    /* outer margin */
    const int pad = S(20);  /* group padding */
    const int gap = S(18);  /* gap between groups */
    const int rowH = S(36);
    const int capH = S(44);
    const int btnW = S(104);
    const int titleH = S(34); /* group title + breathing room */
    const int capGap = S(20); /* caption above a field */

    int gw = w - 2 * m;
    int fx = m + pad, fw = gw - 2 * pad;
    int y = S(104);

    /* Group A: 目标程序 */
    int aH = pad + titleH + rowH + S(10) + S(18) + pad;
    SetRect(&g_rcGroupA, m, y, m + gw, y + aH);
    int ay = y + pad + titleH;
    SetRect(&g_rcTarget, fx, ay, fx + fw - btnW - S(10), ay + rowH);
    SetRect(&g_btnBrowseT.rc, fx + fw - btnW, ay, fx + fw, ay + rowH);
    SetRect(&g_rcHint, fx, ay + rowH + S(10), fx + fw, ay + rowH + S(28));
    y += aH + gap;

    /* Group B: 启动参数与注入模块 */
    int bH = pad + titleH + capGap + rowH + S(14) + capGap + rowH + pad;
    SetRect(&g_rcGroupB, m, y, m + gw, y + bH);
    int by = y + pad + titleH + capGap;
    SetRect(&g_rcArgs, fx, by, fx + fw, by + rowH);
    by += rowH + S(14) + capGap;
    SetRect(&g_rcDll, fx, by, fx + fw - btnW - S(10), by + rowH);
    SetRect(&g_btnBrowseD.rc, fx + fw - btnW, by, fx + fw, by + rowH);
    y += bH + gap;

    /* Group C: 选项与操作 */
    int cH = pad + titleH + rowH + S(16) + capH + pad;
    SetRect(&g_rcGroupC, m, y, m + gw, y + cH);
    int cy = y + pad + titleH;
    SetRect(&g_rcWatch, fx, cy, fx + S(180), cy + rowH);
    SetRect(&g_rcPoll, fx + S(300), cy, fx + S(300) + S(76), cy + rowH);
    SetRect(&g_btnSave.rc, fx + fw - S(104), cy, fx + fw, cy + rowH);
    SetRect(&g_btnScripts.rc, fx + fw - S(104) - S(10) - S(128), cy,
            fx + fw - S(104) - S(10), cy + rowH);
    cy += rowH + S(16);
    SetRect(&g_btnStart.rc, fx, cy, fx + S(220), cy + capH);
    int pidX = fx + S(220) + S(28);
    SetRect(&g_rcPid, pidX + S(42), cy + S(4), pidX + S(42) + S(96), cy + S(4) + rowH);
    SetRect(&g_btnAttach.rc, g_rcPid.right + S(10), cy + S(4),
            g_rcPid.right + S(10) + S(116), cy + S(4) + rowH);
    SetRect(&g_btnStop.rc, fx + fw - S(124), cy + S(4), fx + fw, cy + S(4) + rowH);
    y += cH + gap;

    /* Log group: always stops above the footer line */
    int logH = h - y - S(56);
    if (logH < S(140)) logH = S(140);
    SetRect(&g_rcGroupLog, m, y, m + gw, y + logH);
    SetRect(&g_btnClear.rc, m + gw - pad - S(72), y + pad - S(2),
            m + gw - pad, y + pad + S(26));
    RECT lr = { m + pad, y + pad + titleH, m + gw - pad, y + logH - pad };
    place(g_hLog, lr);

    /* Status in the header */
    SetRect(&g_rcStatus, w - m - S(132), S(32), w - m, S(32) + S(32));

    place(g_hTarget, g_rcTarget);
    place(g_hArgs, g_rcArgs);
    place(g_hDll, g_rcDll);
    place(g_hPoll, g_rcPoll);
    place(g_hPid, g_rcPid);
    place(g_hWatch, g_rcWatch);

    place(g_btnBrowseT.hwnd, g_btnBrowseT.rc);
    place(g_btnBrowseD.hwnd, g_btnBrowseD.rc);
    place(g_btnScripts.hwnd, g_btnScripts.rc);
    place(g_btnSave.hwnd, g_btnSave.rc);
    place(g_btnStart.hwnd, g_btnStart.rc);
    place(g_btnAttach.hwnd, g_btnAttach.rc);
    place(g_btnStop.hwnd, g_btnStop.rc);
    place(g_btnClear.hwnd, g_btnClear.rc);
}

/* ---------- painting ---------- */
static void paint_group(HDC hdc, RECT r, const wchar_t *title) {
    fill_round(hdc, r, S(14), COL_SURFACE);
    stroke_round(hdc, r, S(14), COL_HAIRLINE, 1);
    RECT t = { r.left + S(20), r.top + S(16), r.right - S(20), r.top + S(36) };
    draw_text(hdc, title, t, g_fontSection, COL_INK, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
}

static void paint_field(HDC hdc, RECT r, int id) {
    fill_round(hdc, r, S(10), COL_WELL);
    BOOL focus = g_focus_id == id;
    stroke_round(hdc, r, S(10), focus ? COL_SKY : COL_HAIRLINE_2, focus ? 2 : 1);
}

static void paint_frame(HDC hdc) {
    RECT rc;
    GetClientRect(g_hwnd, &rc);
    FillRect(hdc, &rc, g_brushGround);

    /* header */
    HICON icon = LoadIconW((HINSTANCE)GetWindowLongPtrW(g_hwnd, GWLP_HINSTANCE), MAKEINTRESOURCEW(1));
    if (icon) DrawIconEx(hdc, S(28), S(24), icon, S(40), S(40), 0, NULL, DI_NORMAL);
    RECT t = { S(82), S(20), rc.right - S(180), S(48) };
    draw_text(hdc, L"Chromatic Cloud", t, g_fontTitle, COL_INK, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    RECT sub = { S(82), S(50), rc.right - S(180), S(70) };
    draw_text(hdc, L"启动器 · 注入内核", sub, g_fontMeta, COL_INK_3, DT_LEFT | DT_VCENTER | DT_SINGLELINE);

    HBRUSH hair = CreateSolidBrush(COL_HAIRLINE);
    RECT line = { 0, S(88), rc.right, S(89) };
    FillRect(hdc, &line, hair);
    DeleteObject(hair);

    /* status: dot + label, no fill */
    const wchar_t *label = g_status == 1 ? L"监视中" : g_status == 2 ? L"已停止" : L"就绪";
    COLORREF dot = g_status == 1 ? COL_MINT : g_status == 2 ? COL_AMBER : COL_SKY;
    HBRUSH br = CreateSolidBrush(dot);
    HBRUSH oldb = (HBRUSH)SelectObject(hdc, br);
    Ellipse(hdc, g_rcStatus.left, g_rcStatus.top + S(11), g_rcStatus.left + S(10), g_rcStatus.top + S(21));
    SelectObject(hdc, oldb);
    DeleteObject(br);
    RECT st = { g_rcStatus.left + S(18), g_rcStatus.top, g_rcStatus.right, g_rcStatus.bottom };
    draw_text(hdc, label, st, g_fontUI, COL_INK_2, DT_LEFT | DT_VCENTER | DT_SINGLELINE);

    paint_group(hdc, g_rcGroupA, L"目标程序");
    paint_group(hdc, g_rcGroupB, L"启动参数与注入模块");
    paint_group(hdc, g_rcGroupC, L"选项与操作");
    paint_group(hdc, g_rcGroupLog, L"运行日志");

    paint_field(hdc, g_rcTarget, ID_EDIT_TARGET);
    paint_field(hdc, g_rcArgs, ID_EDIT_ARGS);
    paint_field(hdc, g_rcDll, ID_EDIT_DLL);
    paint_field(hdc, g_rcPoll, ID_EDIT_POLL);
    paint_field(hdc, g_rcPid, ID_EDIT_PID);

    RECT c;
    SetRect(&c, g_rcArgs.left, g_rcArgs.top - S(20), g_rcArgs.right, g_rcArgs.top - S(2));
    draw_text(hdc, L"启动参数", c, g_fontMeta, COL_INK_3, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    SetRect(&c, g_rcDll.left, g_rcDll.top - S(20), g_rcDll.right, g_rcDll.top - S(2));
    draw_text(hdc, L"注入模块", c, g_fontMeta, COL_INK_3, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    SetRect(&c, g_rcPoll.left - S(120), g_rcPoll.top, g_rcPoll.left - S(12), g_rcPoll.bottom);
    draw_text(hdc, L"轮询间隔 (ms)", c, g_fontMeta, COL_INK_3, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
    SetRect(&c, g_rcPid.left - S(42), g_rcPid.top, g_rcPid.left - S(8), g_rcPid.bottom);
    draw_text(hdc, L"PID", c, g_fontMeta, COL_INK_3, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);

    const wchar_t *hint = g_hint_state == 1 ? L"已识别 64 位可执行文件，可以启动"
                      : g_hint_state == 2 ? L"路径无效，或不是 64 位程序"
                      : L"选择网易云音乐的 cloudmusic.exe，或其他 Chromium 内核程序";
    COLORREF hc = g_hint_state == 1 ? COL_MINT : g_hint_state == 2 ? COL_ROSE : COL_INK_3;
    draw_text(hdc, hint, g_rcHint, g_fontMeta, hc, DT_LEFT | DT_VCENTER | DT_SINGLELINE);

    RECT f = { S(28), rc.bottom - S(34), rc.right - S(28), rc.bottom - S(12) };
    draw_text(hdc, L"MSVC x64 · 静态运行库 · 支持网易云音乐 / QQNT / Chrome / Edge 等 Chromium 内核程序",
              f, g_fontMeta, COL_INK_3, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
}

static void paint_button(DRAWITEMSTRUCT *di, const Btn *b) {
    HDC hdc = di->hDC;
    RECT r = di->rcItem;
    HBRUSH under = CreateSolidBrush(COL_SURFACE);
    FillRect(hdc, &r, under);
    DeleteObject(under);
    BOOL dis = (di->itemState & ODS_DISABLED) != 0;
    BOOL down = (di->itemState & ODS_SELECTED) != 0;
    BOOL hot = GetPropW(di->hwndItem, L"cchover") != NULL;

    if (b->kind == BK_PRIMARY) {
        fill_round(hdc, r, S(12), dis ? COL_WELL : (down ? COL_PEARL_DOWN : COL_PEARL));
        draw_text(hdc, b->label, r, g_fontBtn, dis ? COL_INK_3 : COL_ON_PEARL,
                  DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        return;
    }
    if (b->kind == BK_QUIET) {
        if (hot || down) fill_round(hdc, r, S(10), RGB(24, 28, 35));
        draw_text(hdc, b->label, r, g_fontUI, dis ? COL_INK_3 : (hot ? COL_INK : COL_INK_2),
                  DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        return;
    }
    if (hot) fill_round(hdc, r, S(10), RGB(26, 31, 39));
    stroke_round(hdc, r, S(10), dis ? COL_HAIRLINE : (hot ? RGB(72, 78, 90) : COL_HAIRLINE_2), 1);
    draw_text(hdc, b->label, r, g_fontUI, dis ? COL_INK_3 : COL_INK,
              DT_CENTER | DT_VCENTER | DT_SINGLELINE);
}

static void paint_checkbox(DRAWITEMSTRUCT *di) {
    HDC hdc = di->hDC;
    RECT r = di->rcItem;
    HBRUSH under = CreateSolidBrush(COL_SURFACE);
    FillRect(hdc, &r, under);
    DeleteObject(under);
    BOOL hot = GetPropW(di->hwndItem, L"cchover") != NULL;
    int box = S(16);
    RECT b;
    b.left = r.left;
    b.top = r.top + (r.bottom - r.top - box) / 2;
    b.right = b.left + box;
    b.bottom = b.top + box;
    fill_round(hdc, b, S(4), COL_WELL);
    stroke_round(hdc, b, S(4), g_watch ? COL_SKY : COL_HAIRLINE_2, 1);
    if (g_watch) {
        HPEN pen = CreatePen(PS_SOLID, S(2), COL_SKY);
        HPEN oldp = (HPEN)SelectObject(hdc, pen);
        MoveToEx(hdc, b.left + S(4), b.top + S(8), NULL);
        LineTo(hdc, b.left + S(7), b.top + S(11));
        LineTo(hdc, b.left + S(12), b.top + S(5));
        SelectObject(hdc, oldp);
        DeleteObject(pen);
    }
    RECT t = { b.right + S(10), r.top, r.right, r.bottom };
    draw_text(hdc, L"自动注入子进程", t, g_fontUI, hot ? COL_INK : COL_INK_2,
              DT_LEFT | DT_VCENTER | DT_SINGLELINE);
}

static void paint_log_item(DRAWITEMSTRUCT *di) {
    HDC hdc = di->hDC;
    RECT r = di->rcItem;
    HBRUSH br = CreateSolidBrush(COL_SURFACE);
    FillRect(hdc, &r, br);
    DeleteObject(br);
    wchar_t buf[2048];
    if (SendMessageW(di->hwndItem, LB_GETTEXT, di->itemID, (LPARAM)buf) != LB_ERR) {
        int level = (int)di->itemData;
        COLORREF col = level == LOG_OK ? COL_MINT : level == LOG_WARN ? COL_AMBER
                     : level == LOG_ERR ? COL_ROSE : COL_INK_2;
        RECT t = r;
        t.left += S(12);
        draw_text(hdc, buf, t, g_fontMono, col, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
    }
}

/* hover tracking for owner-drawn controls */
static LRESULT CALLBACK hover_proc(HWND h, UINT msg, WPARAM wp, LPARAM lp,
                                   UINT_PTR id, DWORD_PTR ref) {
    (void)id; (void)ref;
    switch (msg) {
    case WM_MOUSEMOVE:
        if (!GetPropW(h, L"cchover")) {
            SetPropW(h, L"cchover", (HANDLE)1);
            TRACKMOUSEEVENT tme;
            tme.cbSize = sizeof(tme);
            tme.dwFlags = TME_LEAVE;
            tme.hwndTrack = h;
            tme.dwHoverTime = 0;
            TrackMouseEvent(&tme);
            InvalidateRect(h, NULL, FALSE);
        }
        break;
    case WM_MOUSELEAVE:
        RemovePropW(h, L"cchover");
        InvalidateRect(h, NULL, FALSE);
        break;
    case WM_SETFOCUS:
    case WM_KILLFOCUS:
        InvalidateRect(h, NULL, FALSE);
        break;
    case WM_NCDESTROY:
        RemovePropW(h, L"cchover");
        break;
    }
    return DefSubclassProc(h, msg, wp, lp);
}

static HWND make_edit(HWND parent, int id, const wchar_t *text, DWORD extra) {
    HWND h = CreateWindowExW(0, L"Edit", text, extra | WS_CHILD | WS_VISIBLE | ES_AUTOHSCROLL,
                             0, 0, 100, 24, parent, (HMENU)(INT_PTR)id,
                             (HINSTANCE)GetWindowLongPtrW(parent, GWLP_HINSTANCE), NULL);
    if (h) {
        SendMessageW(h, WM_SETFONT, (WPARAM)g_fontUI, TRUE);
        SendMessageW(h, EM_SETMARGINS, EC_LEFTMARGIN | EC_RIGHTMARGIN, MAKELPARAM(S(12), S(12)));
    }
    return h;
}

static HWND make_button(HWND parent, int id, const wchar_t *label, int kind, Btn *slot) {
    HWND h = CreateWindowExW(0, L"Button", label,
                             BS_OWNERDRAW | WS_CHILD | WS_VISIBLE | WS_TABSTOP,
                             0, 0, 100, 24, parent, (HMENU)(INT_PTR)id,
                             (HINSTANCE)GetWindowLongPtrW(parent, GWLP_HINSTANCE), NULL);
    if (h) {
        SendMessageW(h, WM_SETFONT, (WPARAM)g_fontUI, TRUE);
        SetWindowSubclass(h, hover_proc, 1, 0);
    }
    if (slot) { slot->hwnd = h; slot->label = label; slot->kind = kind; }
    return h;
}

static void build_fonts(void) {
    if (g_fontTitle) {
        DeleteObject(g_fontTitle); DeleteObject(g_fontSection); DeleteObject(g_fontUI);
        DeleteObject(g_fontMeta); DeleteObject(g_fontMono); DeleteObject(g_fontBtn);
    }
    g_fontTitle = CreateFontW(-S(22), 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET,
                              OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                              DEFAULT_PITCH | FF_DONTCARE, L"Segoe UI Variable Display");
    g_fontSection = CreateFontW(-S(13), 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET,
                                OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                                DEFAULT_PITCH | FF_DONTCARE, L"Segoe UI Variable Text");
    g_fontUI = CreateFontW(-S(13), 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET,
                           OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                           DEFAULT_PITCH | FF_DONTCARE, L"Segoe UI Variable Text");
    g_fontMeta = CreateFontW(-S(12), 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET,
                             OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                             DEFAULT_PITCH | FF_DONTCARE, L"Segoe UI Variable Text");
    g_fontMono = CreateFontW(-S(12), 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET,
                             OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                             DEFAULT_PITCH | FF_DONTCARE, L"Cascadia Mono");
    g_fontBtn = CreateFontW(-S(14), 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET,
                            OUT_TT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                            DEFAULT_PITCH | FF_DONTCARE, L"Segoe UI Variable Text");
}

static void update_dpi(HWND hwnd) {
    typedef UINT (WINAPI *FN_GetDpi)(HWND);
    typedef UINT (WINAPI *FN_GetDpiSys)(void);
    HMODULE user32 = GetModuleHandleW(L"user32.dll");
    FN_GetDpi fn = user32 ? (FN_GetDpi)(void *)GetProcAddress(user32, "GetDpiForWindow") : NULL;
    FN_GetDpiSys fns = user32 ? (FN_GetDpiSys)(void *)GetProcAddress(user32, "GetDpiForSystem") : NULL;
    UINT dpi = 96;
    if (fn && hwnd) dpi = fn(hwnd);
    else if (fns) dpi = fns();
    if (!dpi) dpi = 96;
    g_scale = (float)dpi / 96.0f;
}

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
    case WM_CREATE: {
        g_hwnd = hwnd;
        update_dpi(hwnd);
        build_fonts();

        g_hTarget = make_edit(hwnd, ID_EDIT_TARGET, L"", 0);
        g_hArgs = make_edit(hwnd, ID_EDIT_ARGS, L"", 0);
        g_hDll = make_edit(hwnd, ID_EDIT_DLL, L"chromatic.dll", 0);
        g_hPoll = make_edit(hwnd, ID_EDIT_POLL, L"15", ES_NUMBER);
        g_hPid = make_edit(hwnd, ID_EDIT_PID, L"", ES_NUMBER);

        make_button(hwnd, ID_BTN_BROWSE_T, L"浏览", BK_GHOST, &g_btnBrowseT);
        make_button(hwnd, ID_BTN_BROWSE_D, L"浏览", BK_GHOST, &g_btnBrowseD);
        make_button(hwnd, ID_BTN_SCRIPTS, L"打开脚本目录", BK_GHOST, &g_btnScripts);
        make_button(hwnd, ID_BTN_SAVE, L"保存配置", BK_GHOST, &g_btnSave);
        g_hBtnStart = make_button(hwnd, ID_BTN_START, L"启动并注入", BK_PRIMARY, &g_btnStart);
        g_hBtnAttach = make_button(hwnd, ID_BTN_ATTACH, L"附加到进程", BK_GHOST, &g_btnAttach);
        g_hBtnStop = make_button(hwnd, ID_BTN_STOP, L"停止监视", BK_GHOST, &g_btnStop);
        make_button(hwnd, ID_BTN_CLEAR, L"清空", BK_QUIET, &g_btnClear);
        EnableWindow(g_hBtnStop, FALSE);

        g_hWatch = CreateWindowExW(0, L"Button", L"",
                                   BS_OWNERDRAW | WS_CHILD | WS_VISIBLE | WS_TABSTOP,
                                   0, 0, 100, 24, hwnd, (HMENU)(INT_PTR)ID_CHK_WATCH,
                                   (HINSTANCE)GetWindowLongPtrW(hwnd, GWLP_HINSTANCE), NULL);
        if (g_hWatch) {
            SendMessageW(g_hWatch, WM_SETFONT, (WPARAM)g_fontUI, TRUE);
            SetWindowSubclass(g_hWatch, hover_proc, 1, 0);
        }

        g_hLog = CreateWindowExW(0, L"ListBox", L"",
                                 WS_CHILD | WS_VISIBLE | LBS_OWNERDRAWFIXED | LBS_HASSTRINGS |
                                 LBS_NOINTEGRALHEIGHT | WS_VSCROLL | WS_TABSTOP,
                                 0, 0, 100, 100, hwnd, (HMENU)(INT_PTR)ID_LOG,
                                 (HINSTANCE)GetWindowLongPtrW(hwnd, GWLP_HINSTANCE), NULL);
        if (g_hLog) {
            SetWindowTheme(g_hLog, L"DarkMode_Explorer", NULL);
            SendMessageW(g_hLog, WM_SETFONT, (WPARAM)g_fontMono, TRUE);
            SendMessageW(g_hLog, LB_SETITEMHEIGHT, 0, S(22));
        }

        RECT rc;
        GetClientRect(hwnd, &rc);
        layout(rc.right, rc.bottom);
        load_config();
        refresh_target_hint();
        append_log(LOG_INFO, L"启动器已就绪。选择目标程序后点击「启动并注入」。");
        append_log(LOG_INFO, L"脚本放在 %USERPROFILE%\\.chromatic\\<目标exe名>\\scripts 目录，自动热加载。");
        return 0;
    }
    case WM_SIZE:
        layout(LOWORD(lParam), HIWORD(lParam));
        InvalidateRect(hwnd, NULL, FALSE);
        return 0;
    case WM_GETMINMAXINFO: {
        MINMAXINFO *mmi = (MINMAXINFO *)lParam;
        mmi->ptMinTrackSize.x = S(980);
        mmi->ptMinTrackSize.y = S(860);
        return 0;
    }
    case WM_DPICHANGED: {
        RECT *r = (RECT *)lParam;
        SetWindowPos(hwnd, NULL, r->left, r->top, r->right - r->left, r->bottom - r->top,
                     SWP_NOZORDER | SWP_NOACTIVATE);
        update_dpi(hwnd);
        build_fonts();
        if (g_hLog) SendMessageW(g_hLog, LB_SETITEMHEIGHT, 0, S(22));
        RECT rc;
        GetClientRect(hwnd, &rc);
        layout(rc.right, rc.bottom);
        InvalidateRect(hwnd, NULL, FALSE);
        return 0;
    }
    case WM_ERASEBKGND:
        return 1;
    case WM_PAINT: {
        PAINTSTRUCT ps;
        HDC hdc = BeginPaint(hwnd, &ps);
        paint_frame(hdc);
        EndPaint(hwnd, &ps);
        return 0;
    }
    case WM_CTLCOLOREDIT: {
        HDC hdc = (HDC)wParam;
        SetBkColor(hdc, COL_WELL);
        SetTextColor(hdc, COL_INK);
        return (LRESULT)g_brushWell;
    }
    case WM_CTLCOLORLISTBOX: {
        HDC hdc = (HDC)wParam;
        SetBkColor(hdc, COL_SURFACE);
        SetTextColor(hdc, COL_INK);
        return (LRESULT)g_brushSurface;
    }
    case WM_CTLCOLORBTN: {
        HDC hdc = (HDC)wParam;
        SetBkColor(hdc, COL_SURFACE);
        SetTextColor(hdc, COL_INK);
        return (LRESULT)g_brushSurface;
    }
    case WM_CTLCOLORSTATIC: {
        HDC hdc = (HDC)wParam;
        SetBkMode(hdc, TRANSPARENT);
        SetTextColor(hdc, COL_INK_2);
        return (LRESULT)g_brushGround;
    }
    case WM_DRAWITEM: {
        DRAWITEMSTRUCT *di = (DRAWITEMSTRUCT *)lParam;
        switch (di->CtlID) {
        case ID_BTN_BROWSE_T: paint_button(di, &g_btnBrowseT); return TRUE;
        case ID_BTN_BROWSE_D: paint_button(di, &g_btnBrowseD); return TRUE;
        case ID_BTN_SCRIPTS: paint_button(di, &g_btnScripts); return TRUE;
        case ID_BTN_SAVE:    paint_button(di, &g_btnSave);    return TRUE;
        case ID_BTN_START:   paint_button(di, &g_btnStart);   return TRUE;
        case ID_BTN_ATTACH:  paint_button(di, &g_btnAttach);  return TRUE;
        case ID_BTN_STOP:    paint_button(di, &g_btnStop);    return TRUE;
        case ID_BTN_CLEAR:   paint_button(di, &g_btnClear);   return TRUE;
        case ID_CHK_WATCH:   paint_checkbox(di);              return TRUE;
        case ID_LOG:         paint_log_item(di);              return TRUE;
        }
        return FALSE;
    }
    case WM_COMMAND: {
        int id = LOWORD(wParam);
        int code = HIWORD(wParam);
        if (code == EN_CHANGE && id == ID_EDIT_TARGET) { refresh_target_hint(); return 0; }
        if (code == EN_SETFOCUS || code == EN_KILLFOCUS) {
            g_focus_id = (code == EN_SETFOCUS) ? id : 0;
            InvalidateRect(hwnd, NULL, FALSE);
            return 0;
        }
        switch (id) {
        case ID_CHK_WATCH:
            g_watch = !g_watch;
            InvalidateRect(g_hWatch, NULL, FALSE);
            return 0;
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
                MessageBoxW(hwnd, L"还没有选择目标程序。\n\n请点击「浏览」选择网易云音乐的 cloudmusic.exe，再点「启动并注入」。",
                            L"请先选择目标程序", MB_OK | MB_ICONINFORMATION);
                free(cfg);
                SetFocus(g_hTarget);
                return 0;
            }
            if (!loader_file_exists(cfg->target)) {
                wchar_t buf[4300];
                swprintf(buf, 4300, L"找不到目标程序：\n%s\n\n请点击「浏览」重新选择。", cfg->target);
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
        if (g_silent) {
            /* 一键模式：网易云退出且子进程稳定后，启动器随之退出 */
            append_log(wParam ? LOG_OK : LOG_WARN,
                       wParam ? L"任务完成。" : L"任务未成功完成，请查看上方错误提示。");
            PostQuitMessage(wParam ? 0 : 3);
            return 0;
        }
        append_log(wParam ? LOG_OK : LOG_WARN,
                   wParam ? L"任务完成。" : L"任务未成功完成，请查看上方错误提示。");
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
    (void)hPrev;
    setlocale(LC_ALL, ".UTF8");

    /* 一键模式（默认）：自动定位网易云音乐并后台注入，找不到路径才弹框。
       --gui 打开完整设置界面；--help 查看说明。chromatic-loader.exe 控制台
       注入器仍保留在同目录，供需要精确控制的高级用户使用。 */
    {
        int want_gui = 0, want_help = 0;
        wchar_t *ctx = NULL;
        wchar_t *tok = wcstok_s(lpCmdLine, L" \t", &ctx);
        while (tok) {
            if (_wcsicmp(tok, L"--gui") == 0 || _wcsicmp(tok, L"-g") == 0) want_gui = 1;
            else if (_wcsicmp(tok, L"--help") == 0 || _wcsicmp(tok, L"-h") == 0) want_help = 1;
            tok = wcstok_s(NULL, L" \t", &ctx);
        }
        if (want_help) {
            MessageBoxW(NULL,
                        L"Chromatic Cloud 启动器\n\n"
                        L"默认（无参数）：自动定位网易云音乐 → 后台注入 → 网易云关闭后自动退出。\n"
                        L"未找到网易云时弹出提示，手动选择 cloudmusic.exe 并记住。\n\n"
                        L"--gui    打开完整设置界面（手动选择目标 / 参数 / 附加进程）\n"
                        L"--help   显示本说明\n\n"
                        L"控制台版注入器 chromatic-loader.exe 保留在同一目录，\n"
                        L"支持 --exe / --attach / --dll 等参数。",
                        L"用法", MB_OK | MB_ICONINFORMATION);
            return 0;
        }
        if (!want_gui) {
            loader_set_log(gui_log, NULL);
            g_brushGround = CreateSolidBrush(COL_GROUND);
            g_brushWell = CreateSolidBrush(COL_WELL);
            g_brushSurface = CreateSolidBrush(COL_SURFACE);
            g_hStopEvent = CreateEventW(NULL, TRUE, FALSE, NULL);
            INITCOMMONCONTROLSEX icc;
            icc.dwSize = sizeof(icc);
            icc.dwICC = ICC_STANDARD_CLASSES;
            InitCommonControlsEx(&icc);
            return one_click_run(hInst, nCmdShow);
        }
    }

    loader_set_log(gui_log, NULL);

    INITCOMMONCONTROLSEX icc;
    icc.dwSize = sizeof(icc);
    icc.dwICC = ICC_STANDARD_CLASSES;
    InitCommonControlsEx(&icc);

    HMODULE user32 = GetModuleHandleW(L"user32.dll");
    typedef BOOL (WINAPI *FN_SetDpiCtx)(DPI_AWARENESS_CONTEXT);
    FN_SetDpiCtx set_dpi = user32 ? (FN_SetDpiCtx)(void *)GetProcAddress(user32, "SetProcessDpiAwarenessContext") : NULL;
    if (set_dpi) set_dpi(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    else SetProcessDPIAware();

    g_hStopEvent = CreateEventW(NULL, TRUE, FALSE, NULL);
    g_brushGround = CreateSolidBrush(COL_GROUND);
    g_brushWell = CreateSolidBrush(COL_WELL);
    g_brushSurface = CreateSolidBrush(COL_SURFACE);

    WNDCLASSW wc;
    memset(&wc, 0, sizeof(wc));
    wc.lpfnWndProc = WndProc;
    wc.hInstance = hInst;
    wc.hIcon = LoadIconW(hInst, MAKEINTRESOURCEW(1));
    wc.hCursor = LoadCursorW(NULL, IDC_ARROW);
    wc.hbrBackground = g_brushGround;
    wc.lpszClassName = L"ChromaticLauncherGUI";
    if (!RegisterClassW(&wc)) return 1;

    int sw = GetSystemMetrics(SM_CXSCREEN), sh = GetSystemMetrics(SM_CYSCREEN);
    update_dpi(NULL);
    int ww = S(1040), wh = S(900);
    int x = (sw - ww) / 2, y = (sh - wh) / 2;
    HWND hwnd = CreateWindowExW(0, wc.lpszClassName, L"Chromatic Cloud 启动器",
                                WS_OVERLAPPEDWINDOW, x, y, ww, wh,
                                NULL, NULL, hInst, NULL);
    if (!hwnd) return 1;

    /* dark title bar (Win10 2004+ uses attribute 20, earlier builds 19) */
    HMODULE dwm = LoadLibraryW(L"dwmapi.dll");
    if (dwm) {
        typedef HRESULT (WINAPI *FN_DwmSet)(HWND, DWORD, LPCVOID, DWORD);
        FN_DwmSet set = (FN_DwmSet)(void *)GetProcAddress(dwm, "DwmSetWindowAttribute");
        if (set) {
            BOOL on = TRUE;
            set(hwnd, 20, &on, sizeof(on));
            set(hwnd, 19, &on, sizeof(on));
        }
    }

    ShowWindow(hwnd, nCmdShow);
    UpdateWindow(hwnd);

    MSG msg;
    while (GetMessageW(&msg, NULL, 0, 0)) {
        if (IsDialogMessageW(hwnd, &msg)) continue;
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    return (int)msg.wParam;
}
