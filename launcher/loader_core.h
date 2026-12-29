#pragma once

#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    LOG_INFO = 0,
    LOG_OK,
    LOG_WARN,
    LOG_ERR
} LogLevel;

typedef void (*LoaderLogFn)(LogLevel level, const char *msg, void *user);

void loader_set_log(LoaderLogFn fn, void *user);
void loader_log(LogLevel level, const char *fmt, ...);

wchar_t *loader_utf8_to_wide(const char *s);
void loader_get_exe_dir(wchar_t *buf, DWORD cch);
wchar_t *loader_resolve_path(const char *input, const wchar_t *base_dir);
BOOL loader_file_exists(const wchar_t *path);
BOOL loader_is_64bit_image(const wchar_t *path);
BOOL loader_inject_dll(DWORD pid, const wchar_t *dll_path, BOOL suspend_first);
BOOL loader_process_alive(DWORD pid);

typedef struct {
    DWORD *items;
    size_t count;
    size_t cap;
} PidSet;

BOOL pidset_has(const PidSet *s, DWORD pid);
BOOL pidset_add(PidSet *s, DWORD pid);
void pidset_free(PidSet *s);

typedef struct {
    DWORD pid;
    DWORD parent;
} ProcNode;

typedef struct {
    ProcNode *items;
    size_t count;
    size_t cap;
} ProcMap;

void procmap_add(ProcMap *m, DWORD pid, DWORD parent);
void procmap_free(ProcMap *m);
BOOL procmap_is_descendant(const ProcMap *m, const PidSet *injected, DWORD pid);

/* One snapshot pass: find and inject new descendants (or same-image processes). */
BOOL loader_scan_children(const wchar_t *target_path, const wchar_t *dll_path, PidSet *set);

#ifdef __cplusplus
}
#endif
