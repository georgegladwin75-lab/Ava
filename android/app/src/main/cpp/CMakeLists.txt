cmake_minimum_required(VERSION 3.22.1)
project(nova_llama_runtime LANGUAGES C CXX)

include(FetchContent)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_MTMD ON CACHE BOOL "" FORCE)
set(LLAMA_CURL OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_LLAMAFILE OFF CACHE BOOL "" FORCE)

FetchContent_Declare(
    llama_cpp
    GIT_REPOSITORY https://github.com/ggml-org/llama.cpp.git
    GIT_TAG 96eb41bc4884855eacbd64077bc9a00e839a73eb
    GIT_SHALLOW FALSE
)
FetchContent_MakeAvailable(llama_cpp)

add_library(nova_llama_jni SHARED nova_llama_jni.cpp)
target_compile_features(nova_llama_jni PRIVATE cxx_std_17)
target_compile_options(nova_llama_jni PRIVATE -O3 -fvisibility=hidden)
find_library(android-lib android)
find_library(log-lib log)
target_link_libraries(nova_llama_jni PRIVATE llama mtmd ${android-lib} ${log-lib})
