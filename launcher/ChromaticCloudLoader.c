/*
 * ChromaticCloudLoader.c - 中文控制台启动器（通用 x64）
 *
 * 编译（MSVC x64）：见 build_loader.bat
 */
#include "loader_core.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static void print_help(void) {
    printf(
        "chromatic 启动器（控制台版）\n\n"
        "用法：\n"
        "  ChromaticCloudLoader.exe [--exe <目标.exe>] [--args \"<参数>\"]\n"
        "                       [--dll <ChromaticCloud.dll>] [--attach <PID>]\n"
        "                       [--no-watch] [--poll <毫秒>] [--help]\n\n"
        "选项：\n"
        "  --exe <路径>     启动目标程序并注入\n"
        "  --args <内容>    传给目标程序的命令行参数\n"
        "  --dll <路径>     要注入的 DLL（默认：同目录 ChromaticCloud.dll）\n"
        "  --attach <PID>   注入到已运行的进程\n"
        "  --no-watch       不监视/注入子进程\n"
        "  --poll <毫秒>    子进程轮询间隔（默认 15）\n"
        "  --help           显示本帮助\n\n"
        "省略 --exe 与 --attach 时，读取同目录 config.ini：\n"
        "  target=C:\\Path\\To\\App.exe\n"
        "  args=\n"
        "  dll=ChromaticCloud.dll\n"
        "  watch_children=1\n"
        "  poll_ms=15\n"
    );
}

static void trim(char *s) {
    char *a = s;
    while (*a == ' ' || *a == '\t' || *a == '\r' || *a == '\n') a++;
    char *b = a + strlen(a);
    while (b > a && (b[-1] == ' ' || b[-1] == '\t' || b[-1] == '\r' || b[-1] == '\n')) b--;
    *b = '\0';
    memmove(s, a, (size_t)(b - a) + 1);
}

static void strip_quotes(char *s) {
    size_t n = strlen(s);
    if (n >= 2 && ((s[0] == '"' && s[n - 1] == '"') || (s[0] == '\'' && s[n - 1] == '\''))) {
        s[n - 1] = '\0';
        memmove(s, s + 1, n - 1);
    }
}

static void console_log(LogLevel level, const char *msg, void *user) {
    (void)user;
    time_t now = time(NULL);
    struct tm t;
    localtime_s(&t, &now);
    const char *tag = level == LOG_OK ? "成功" : level == LOG_WARN ? "警告" : level == LOG_ERR ? "错误" : "信息";
    printf("[%02d:%02d:%02d][%s] %s\n", t.tm_hour, t.tm_min, t.tm_sec, tag, msg);
    fflush(stdout);
}

int main(int argc, char **argv) {
    loader_set_log(console_log, NULL);
    wchar_t exe_dir[MAX_PATH];
    loader_get_exe_dir(exe_dir, MAX_PATH);

    char target_arg[4096] = {0};
    char args_arg[4096] = {0};
    char dll_arg[4096] = {0};
    char ini_target[4096] = {0};
    char ini_args[4096] = {0};
    char ini_dll[4096] = "ChromaticCloud.dll";
    int watch = 1;
    int poll_ms = 15;
    DWORD attach_pid = 0;
    int want_help = 0;

    wchar_t ini_path[MAX_PATH];
    swprintf(ini_path, MAX_PATH, L"%s\\config.ini", exe_dir);
    FILE *fp = _wfopen(ini_path, L"r");
    if (fp) {
        char line[8192];
        while (fgets(line, sizeof(line), fp)) {
            trim(line);
            if (!line[0] || line[0] == '#' || line[0] == ';' || line[0] == '[') continue;
            char *eq = strchr(line, '=');
            if (!eq) continue;
            *eq = '\0';
            char *key = line, *val = eq + 1;
            trim(key); trim(val); strip_quotes(val);
            if (_stricmp(key, "target") == 0) snprintf(ini_target, sizeof(ini_target), "%s", val);
            else if (_stricmp(key, "args") == 0) snprintf(ini_args, sizeof(ini_args), "%s", val);
            else if (_stricmp(key, "dll") == 0 && val[0]) snprintf(ini_dll, sizeof(ini_dll), "%s", val);
            else if (_stricmp(key, "watch_children") == 0) watch = atoi(val) != 0;
            else if (_stricmp(key, "poll_ms") == 0) { int v = atoi(val); if (v >= 1 && v <= 1000) poll_ms = v; }
        }
        fclose(fp);
    }

    for (int i = 1; i < argc; i++) {
        if (_stricmp(argv[i], "--help") == 0 || _stricmp(argv[i], "-h") == 0) want_help = 1;
        else if (_stricmp(argv[i], "--exe") == 0 && i + 1 < argc) snprintf(target_arg, sizeof(target_arg), "%s", argv[++i]);
        else if (_stricmp(argv[i], "--args") == 0 && i + 1 < argc) snprintf(args_arg, sizeof(args_arg), "%s", argv[++i]);
        else if (_stricmp(argv[i], "--dll") == 0 && i + 1 < argc) snprintf(dll_arg, sizeof(dll_arg), "%s", argv[++i]);
        else if (_stricmp(argv[i], "--attach") == 0 && i + 1 < argc) attach_pid = (DWORD)strtoul(argv[++i], NULL, 10);
        else if (_stricmp(argv[i], "--no-watch") == 0) watch = 0;
        else if (_stricmp(argv[i], "--poll") == 0 && i + 1 < argc) { int v = atoi(argv[++i]); if (v >= 1 && v <= 1000) poll_ms = v; }
        else {
            fprintf(stderr, "未知参数：%s（可用 --help 查看用法）\n", argv[i]);
            return 2;
        }
    }
    if (want_help) { print_help(); return 0; }

    if (!dll_arg[0]) snprintf(dll_arg, sizeof(dll_arg), "%s", ini_dll);
    wchar_t *dll_path = loader_resolve_path(dll_arg, exe_dir);
    if (!dll_path || !loader_file_exists(dll_path)) {
        fprintf(stderr, "找不到注入模块：%s\n", dll_arg);
        return 1;
    }
    loader_log(LOG_INFO, "注入模块：%ls", dll_path);
    if (!loader_is_64bit_image(dll_path)) {
        loader_log(LOG_ERR, "注入模块不是 64 位程序集，无法注入 64 位进程");
        return 1;
    }

    if (attach_pid) {
        loader_log(LOG_INFO, "附加模式：PID %lu（子进程监视：%s）", attach_pid, watch ? "开启" : "关闭");
        if (!loader_inject_dll(attach_pid, dll_path, FALSE)) return 3;
        PidSet set = {0};
        pidset_add(&set, attach_pid);
        if (watch) {
            loader_log(LOG_INFO, "开始监视子进程，间隔 %d 毫秒……", poll_ms);
            while (1) {
                loader_scan_children(NULL, dll_path, &set);
                Sleep((DWORD)poll_ms);
            }
        }
        pidset_free(&set);
        free(dll_path);
        return 0;
    }

    if (!target_arg[0]) snprintf(target_arg, sizeof(target_arg), "%s", ini_target);
    if (!target_arg[0]) {
        fprintf(stderr, "尚未设置目标程序。请用 --exe <路径> 指定，或在 config.ini 中填写 target。\n");
        return 1;
    }
    wchar_t *target_path = loader_resolve_path(target_arg, exe_dir);
    if (!target_path || !loader_file_exists(target_path)) {
        fprintf(stderr, "目标程序不存在：%s\n", target_arg);
        return 1;
    }
    if (!args_arg[0]) snprintf(args_arg, sizeof(args_arg), "%s", ini_args);

    if (!loader_is_64bit_image(target_path)) {
        loader_log(LOG_ERR, "目标程序是 32 位，无法注入 64 位 ChromaticCloud.dll：%ls", target_path);
        return 1;
    }

    wchar_t target_dir[MAX_PATH];
    wcscpy_s(target_dir, MAX_PATH, target_path);
    wchar_t *slash = wcsrchr(target_dir, L'\\');
    if (slash) *slash = L'\0';

    DWORD cmd_len = (DWORD)wcslen(target_path) + (DWORD)strlen(args_arg) + 16;
    wchar_t *cmdline = (wchar_t *)calloc(cmd_len, sizeof(wchar_t));
    wchar_t *args_w = loader_utf8_to_wide(args_arg);
    if (!cmdline || !args_w) return 1;
    swprintf(cmdline, cmd_len, L"\"%s\"%s%s", target_path, args_w[0] ? L" " : L"", args_w);

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    memset(&si, 0, sizeof(si));
    memset(&pi, 0, sizeof(pi));
    si.cb = sizeof(si);

    loader_log(LOG_INFO, "正在启动目标：%ls", target_path);
    if (!CreateProcessW(target_path, cmdline, NULL, NULL, FALSE,
                        CREATE_SUSPENDED | CREATE_NEW_CONSOLE, NULL, target_dir, &si, &pi)) {
        loader_log(LOG_ERR, "启动目标失败（错误码 %lu）", GetLastError());
        return 1;
    }
    loader_log(LOG_INFO, "目标进程 %lu 已挂起", pi.dwProcessId);

    BOOL injected = loader_inject_dll(pi.dwProcessId, dll_path, FALSE);
    if (ResumeThread(pi.hThread) == (DWORD)-1)
        loader_log(LOG_ERR, "恢复目标进程失败（错误码 %lu）", GetLastError());

    PidSet set = {0};
    pidset_add(&set, pi.dwProcessId);

    if (injected && watch) {
        loader_log(LOG_INFO, "开始监视子进程，间隔 %d 毫秒……（Ctrl+C 停止监视）", poll_ms);
        BOOL root_exited = FALSE;
        DWORD root_exit_tick = 0;
        while (1) {
            DWORD wait_res = root_exited ? WAIT_TIMEOUT : WaitForSingleObject(pi.hProcess, (DWORD)poll_ms);
            if (!root_exited && wait_res == WAIT_OBJECT_0) {
                root_exited = TRUE;
                root_exit_tick = GetTickCount();
                loader_log(LOG_INFO, "主进程 %lu 已退出，继续短暂监视子进程", pi.dwProcessId);
            }
            loader_scan_children(target_path, dll_path, &set);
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
    } else if (!injected) {
        loader_log(LOG_ERR, "首次注入失败，目标已在未加载内核的情况下恢复运行");
    }

    pidset_free(&set);
    free(cmdline);
    free(args_w);
    free(target_path);
    free(dll_path);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return injected ? 0 : 3;
}
