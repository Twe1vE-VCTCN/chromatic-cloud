#include "loader_core.h"
#include <tlhelp32.h>
#include <psapi.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdarg.h>
#include <string.h>
#include <wchar.h>
#include <time.h>

#pragma comment(lib, "psapi.lib")

#ifndef PROCESS_SUSPEND_RESUME
#define PROCESS_SUSPEND_RESUME 0x0800
#endif

typedef LONG NTSTATUS;
#define NT_SUCCESS(s) ((NTSTATUS)(s) >= 0)
typedef enum _PROCESSINFOCLASS {
    ProcessBasicInformation = 0
} PROCESSINFOCLASS;
typedef struct _PROCESS_BASIC_INFORMATION {
    NTSTATUS ExitStatus;
    PVOID PebBaseAddress;
    ULONG_PTR AffinityMask;
    LONG_PTR BasePriority;
    ULONG_PTR UniqueProcessId;
    ULONG_PTR InheritedFromUniqueProcessId;
} PROCESS_BASIC_INFORMATION;
typedef NTSTATUS (NTAPI *FN_NtQueryInformationProcess)(HANDLE, PROCESSINFOCLASS, PVOID, ULONG, PULONG);
typedef NTSTATUS (NTAPI *FN_NtSuspendProcess)(HANDLE);
typedef NTSTATUS (NTAPI *FN_NtResumeProcess)(HANDLE);

static FN_NtQueryInformationProcess pNtQueryInformationProcess = NULL;
static FN_NtSuspendProcess pNtSuspendProcess = NULL;
static FN_NtResumeProcess pNtResumeProcess = NULL;

static LoaderLogFn g_log_fn = NULL;
static void *g_log_user = NULL;

static void loader_init_ntdll(void) {
    static int initialized = 0;
    if (initialized) return;
    initialized = 1;
    HMODULE ntdll = GetModuleHandleW(L"ntdll.dll");
    if (ntdll) {
        pNtQueryInformationProcess = (FN_NtQueryInformationProcess)(void *)GetProcAddress(ntdll, "NtQueryInformationProcess");
        pNtSuspendProcess = (FN_NtSuspendProcess)(void *)GetProcAddress(ntdll, "NtSuspendProcess");
        pNtResumeProcess = (FN_NtResumeProcess)(void *)GetProcAddress(ntdll, "NtResumeProcess");
    }
}

void loader_set_log(LoaderLogFn fn, void *user) {
    g_log_fn = fn;
    g_log_user = user;
}

void loader_log(LogLevel level, const char *fmt, ...) {
    char buf[2048];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(buf, sizeof(buf), fmt, ap);
    va_end(ap);
    if (g_log_fn) {
        g_log_fn(level, buf, g_log_user);
    } else {
        time_t now = time(NULL);
        struct tm t;
        localtime_s(&t, &now);
        const char *tag = level == LOG_OK ? "成功" : level == LOG_WARN ? "警告" : level == LOG_ERR ? "错误" : "信息";
        printf("[%02d:%02d:%02d][%s] %s\n", t.tm_hour, t.tm_min, t.tm_sec, tag, buf);
        fflush(stdout);
    }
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

wchar_t *loader_utf8_to_wide(const char *s) {
    if (!s) return NULL;
    int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, NULL, 0);
    if (n <= 0) return NULL;
    wchar_t *w = (wchar_t *)calloc((size_t)n, sizeof(wchar_t));
    if (!w) return NULL;
    MultiByteToWideChar(CP_UTF8, 0, s, -1, w, n);
    return w;
}

void loader_get_exe_dir(wchar_t *buf, DWORD cch) {
    GetModuleFileNameW(NULL, buf, cch);
    wchar_t *slash = wcsrchr(buf, L'\\');
    if (slash) *slash = L'\0';
}

wchar_t *loader_resolve_path(const char *input, const wchar_t *base_dir) {
    char tmp[4096];
    snprintf(tmp, sizeof(tmp), "%s", input ? input : "");
    trim(tmp);
    strip_quotes(tmp);
    wchar_t *w = loader_utf8_to_wide(tmp);
    if (!w) return NULL;
    if (!w[0]) { free(w); return NULL; }
    for (wchar_t *p = w; *p; p++) if (*p == L'/') *p = L'\\';
    if (w[1] == L':' || w[0] == L'\\') return w;
    DWORD need = (DWORD)(wcslen(base_dir) + wcslen(w) + 4);
    wchar_t *full = (wchar_t *)calloc(need, sizeof(wchar_t));
    if (!full) { free(w); return NULL; }
    swprintf(full, need, L"%s\\%s", base_dir, w);
    free(w);
    return full;
}

BOOL loader_file_exists(const wchar_t *path) {
    if (!path || !path[0]) return FALSE;
    DWORD a = GetFileAttributesW(path);
    return (a != INVALID_FILE_ATTRIBUTES) && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

BOOL loader_is_64bit_image(const wchar_t *path) {
    HANDLE h = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return FALSE;
    IMAGE_DOS_HEADER dos;
    IMAGE_NT_HEADERS64 nt;
    BOOL ok = FALSE;
    if (ReadFile(h, &dos, sizeof(dos), NULL, NULL) && dos.e_magic == IMAGE_DOS_SIGNATURE) {
        if (SetFilePointer(h, dos.e_lfanew, NULL, FILE_BEGIN) != INVALID_SET_FILE_POINTER &&
            ReadFile(h, &nt, sizeof(nt), NULL, NULL) && nt.Signature == IMAGE_NT_SIGNATURE) {
            ok = (nt.FileHeader.Machine == IMAGE_FILE_MACHINE_AMD64 ||
                  nt.FileHeader.Machine == IMAGE_FILE_MACHINE_ARM64);
        }
    }
    CloseHandle(h);
    return ok;
}

static BOOL get_parent_pid(HANDLE h, DWORD *parent) {
    PROCESS_BASIC_INFORMATION pbi;
    ULONG ret = 0;
    loader_init_ntdll();
    if (!pNtQueryInformationProcess) return FALSE;
    memset(&pbi, 0, sizeof(pbi));
    NTSTATUS st = pNtQueryInformationProcess(h, ProcessBasicInformation, &pbi, sizeof(pbi), &ret);
    if (!NT_SUCCESS(st)) return FALSE;
    *parent = (DWORD)pbi.InheritedFromUniqueProcessId;
    return TRUE;
}

static BOOL get_process_image(HANDLE h, wchar_t *buf, DWORD cch) {
    DWORD n = cch;
    if (!QueryFullProcessImageNameW(h, 0, buf, &n)) return FALSE;
    return TRUE;
}

static BOOL is_already_loaded(HANDLE h, const wchar_t *dll_path) {
    HMODULE mods[1024];
    DWORD needed = 0;
    if (!EnumProcessModulesEx(h, mods, sizeof(mods), &needed, LIST_MODULES_64BIT)) return FALSE;
    DWORD count = needed / sizeof(HMODULE);
    if (count > 1024) count = 1024;
    wchar_t path[MAX_PATH];
    for (DWORD i = 0; i < count; i++) {
        if (GetModuleFileNameExW(h, mods[i], path, MAX_PATH)) {
            if (_wcsicmp(path, dll_path) == 0) return TRUE;
        }
    }
    return FALSE;
}

BOOL loader_inject_dll(DWORD pid, const wchar_t *dll_path, BOOL suspend_first) {
    loader_init_ntdll();
    HANDLE h = OpenProcess(PROCESS_CREATE_THREAD | PROCESS_QUERY_INFORMATION |
                           PROCESS_VM_OPERATION | PROCESS_VM_WRITE | PROCESS_VM_READ |
                           PROCESS_SUSPEND_RESUME, FALSE, pid);
    if (!h) {
        DWORD err = GetLastError();
        if (err != ERROR_ACCESS_DENIED && err != ERROR_INVALID_PARAMETER)
            loader_log(LOG_ERR, "进程 %lu：打开失败（错误码 %lu）", pid, err);
        return FALSE;
    }

    BOOL suspended = FALSE;
    BOOL ok = FALSE;
    HANDLE th = NULL;
    LPVOID remote = NULL;

    BOOL wow64 = FALSE;
    if (IsWow64Process(h, &wow64) && wow64) {
        loader_log(LOG_ERR, "进程 %lu 是 32 位程序，无法注入 64 位 ChromaticCloud.dll", pid);
        goto cleanup;
    }

    if (is_already_loaded(h, dll_path)) {
        loader_log(LOG_INFO, "进程 %lu：已加载内核，跳过", pid);
        ok = TRUE;
        goto cleanup;
    }

    if (suspend_first && pNtSuspendProcess) {
        if (NT_SUCCESS(pNtSuspendProcess(h))) suspended = TRUE;
    }

    SIZE_T cb = (wcslen(dll_path) + 1) * sizeof(wchar_t);
    remote = VirtualAllocEx(h, NULL, cb, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
    if (!remote) {
        loader_log(LOG_ERR, "进程 %lu：远程内存分配失败（错误码 %lu）", pid, GetLastError());
        goto cleanup;
    }
    if (!WriteProcessMemory(h, remote, dll_path, cb, NULL)) {
        loader_log(LOG_ERR, "进程 %lu：写入 DLL 路径失败（错误码 %lu）", pid, GetLastError());
        goto cleanup;
    }

    HMODULE k32 = GetModuleHandleW(L"kernel32.dll");
    LPTHREAD_START_ROUTINE load_lib = (LPTHREAD_START_ROUTINE)GetProcAddress(k32, "LoadLibraryW");
    if (!load_lib) {
        loader_log(LOG_ERR, "系统缺少 LoadLibraryW 入口");
        goto cleanup;
    }

    th = CreateRemoteThread(h, NULL, 0, load_lib, remote, 0, NULL);
    if (!th) {
        loader_log(LOG_ERR, "进程 %lu：创建远程线程失败（错误码 %lu，可能是安全软件拦截）", pid, GetLastError());
        goto cleanup;
    }
    if (WaitForSingleObject(th, 8000) != WAIT_OBJECT_0) {
        loader_log(LOG_ERR, "进程 %lu：注入超时（8 秒）", pid);
        goto cleanup;
    }
    DWORD module_base = 0;
    if (!GetExitCodeThread(th, &module_base) || module_base == 0) {
        loader_log(LOG_ERR, "进程 %lu：目标内加载 DLL 失败（可能被安全软件拦截）", pid);
        goto cleanup;
    }
    loader_log(LOG_OK, "进程 %lu：注入成功，模块基址 0x%p", pid, (void *)(ULONG_PTR)module_base);
    ok = TRUE;

cleanup:
    if (th) CloseHandle(th);
    if (remote) VirtualFreeEx(h, remote, 0, MEM_RELEASE);
    if (suspended && pNtResumeProcess) {
        if (!NT_SUCCESS(pNtResumeProcess(h)))
            loader_log(LOG_ERR, "进程 %lu：恢复运行失败！", pid);
    }
    CloseHandle(h);
    return ok;
}

BOOL pidset_has(const PidSet *s, DWORD pid) {
    for (size_t i = 0; i < s->count; i++) if (s->items[i] == pid) return TRUE;
    return FALSE;
}

BOOL pidset_add(PidSet *s, DWORD pid) {
    if (pidset_has(s, pid)) return FALSE;
    if (s->count == s->cap) {
        size_t nc = s->cap ? s->cap * 2 : 64;
        DWORD *p = (DWORD *)realloc(s->items, nc * sizeof(DWORD));
        if (!p) return FALSE;
        s->items = p;
        s->cap = nc;
    }
    s->items[s->count++] = pid;
    return TRUE;
}

void pidset_free(PidSet *s) {
    free(s->items);
    s->items = NULL;
    s->count = s->cap = 0;
}

void procmap_add(ProcMap *m, DWORD pid, DWORD parent) {
    if (m->count == m->cap) {
        size_t nc = m->cap ? m->cap * 2 : 256;
        ProcNode *p = (ProcNode *)realloc(m->items, nc * sizeof(ProcNode));
        if (!p) return;
        m->items = p;
        m->cap = nc;
    }
    m->items[m->count].pid = pid;
    m->items[m->count].parent = parent;
    m->count++;
}

void procmap_free(ProcMap *m) {
    free(m->items);
    m->items = NULL;
    m->count = m->cap = 0;
}

BOOL procmap_is_descendant(const ProcMap *m, const PidSet *injected, DWORD pid) {
    DWORD cur = pid;
    for (int depth = 0; depth < 10; depth++) {
        DWORD parent = 0;
        BOOL found = FALSE;
        for (size_t i = 0; i < m->count; i++) {
            if (m->items[i].pid == cur) {
                parent = m->items[i].parent;
                found = TRUE;
                break;
            }
        }
        if (!found || parent == 0 || parent == cur) return FALSE;
        if (pidset_has(injected, parent)) return TRUE;
        cur = parent;
    }
    return FALSE;
}

BOOL loader_process_alive(DWORD pid) {
    HANDLE h = OpenProcess(SYNCHRONIZE, FALSE, pid);
    if (!h) return FALSE;
    BOOL alive = (WaitForSingleObject(h, 0) == WAIT_TIMEOUT);
    CloseHandle(h);
    return alive;
}

BOOL loader_scan_children(const wchar_t *target_path, const wchar_t *dll_path, PidSet *set) {
    BOOL any = FALSE;
    HANDLE hSnap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (hSnap == INVALID_HANDLE_VALUE) return FALSE;

    const wchar_t *target_name = target_path ? wcsrchr(target_path, L'\\') : NULL;
    target_name = target_name ? target_name + 1 : target_path;

    ProcMap map = {0};
    PROCESSENTRY32W pe;
    pe.dwSize = sizeof(pe);
    if (Process32FirstW(hSnap, &pe)) {
        do {
            procmap_add(&map, pe.th32ProcessID, pe.th32ParentProcessID);
        } while (Process32NextW(hSnap, &pe));
    }
    if (Process32FirstW(hSnap, &pe)) {
        do {
            if (pe.th32ProcessID == 0 || pe.th32ProcessID == 4 ||
                pe.th32ProcessID == GetCurrentProcessId() ||
                pidset_has(set, pe.th32ProcessID)) continue;
            BOOL child = procmap_is_descendant(&map, set, pe.th32ProcessID);
            if (!child && target_path) {
                HANDLE ph = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pe.th32ProcessID);
                if (ph) {
                    wchar_t img[MAX_PATH];
                    if (get_process_image(ph, img, MAX_PATH) && _wcsicmp(img, target_path) == 0)
                        child = TRUE;
                    CloseHandle(ph);
                }
            }
            if (child) {
                /* Only inject the target's own process image. Chromium/CEF
                   spawn their renderers with the same exe name, while helper
                   processes (conhost, crash reporter) must not load the DLL. */
                if (target_name && _wcsicmp(pe.szExeFile, target_name) != 0)
                    continue;
                /* Do not NtSuspendProcess: newly created remote threads inherit
                   the suspend state and would wait until resume, racing with
                   the path buffer being freed. */
                if (loader_inject_dll(pe.th32ProcessID, dll_path, FALSE)) {
                    pidset_add(set, pe.th32ProcessID);
                    any = TRUE;
                }
            }
        } while (Process32NextW(hSnap, &pe));
    }
    procmap_free(&map);
    CloseHandle(hSnap);
    return any;
}
