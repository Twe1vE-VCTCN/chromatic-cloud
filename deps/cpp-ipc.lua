package("cpp-ipc")
    set_description("A modern C++ library for IPC, inspired by nanomsg.")
    set_license("MIT")
    add_deps("cmake")
    set_sourcedir(path.join(os.scriptdir(), "cpp-ipc"))
    add_configs("shared", {description = "Build shared library.", default = false, type = "boolean", readonly = true})
    on_install(function (package)
        import("package.tools.cmake").install(package, {
            "-DLIBIPC_BUILD_TESTS=OFF",
            "-DLIBIPC_BUILD_DEMOS=OFF",
            "-DLIBIPC_BUILD_SHARED_LIBS=OFF",
            "-DLIBIPC_USE_STATIC_CRT=" .. (package:config("mt") and "ON" or "OFF"),
        })
    end)
    on_test(function (package)
        assert(package:check_cxxsnippets({test = [[
            #include <libipc/ipc.h>
            void test() {
                ipc::chan ch;
            }
        ]]}, {configs = {languages = "c++17"}}))
    end)
package_end()
