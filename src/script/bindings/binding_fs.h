#pragma once

// Manual binding extension for fs APIs added on top of Breeze.JS bindgen output.
#include "binding_types.h"
#include "quickjspp.hpp"

template <typename T> struct js_bind;

template <> struct qjs::js_traits<chromatic::js::fs> {
    static chromatic::js::fs unwrap(JSContext *ctx, JSValueConst v) {
        return chromatic::js::fs{};
    }

    static JSValue wrap(JSContext *ctx, const chromatic::js::fs &val) noexcept {
        return JS_NewObject(ctx);
    }
};

template <> struct js_bind<chromatic::js::fs> {
    static void bind(qjs::Context::Module &mod) {
        mod.class_<chromatic::js::fs>("fs")
            .constructor<>()
                .static_fun<&chromatic::js::fs::data_dir>("data_dir")
                .static_fun<&chromatic::js::fs::exe_dir>("exe_dir")
                .static_fun<&chromatic::js::fs::read_text>("read_text")
                .static_fun<&chromatic::js::fs::write_text>("write_text")
                .static_fun<&chromatic::js::fs::exists>("exists")
                .static_fun<&chromatic::js::fs::is_dir>("is_dir")
                .static_fun<&chromatic::js::fs::file_size>("file_size")
                .static_fun<&chromatic::js::fs::list>("list")
                .static_fun<&chromatic::js::fs::create_dir>("create_dir")
                .static_fun<&chromatic::js::fs::remove>("remove")
                .static_fun<&chromatic::js::fs::extract_zip>("extract_zip")
            ;
    }
};
