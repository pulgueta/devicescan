project(DeviceScanImagePipeline)
cmake_minimum_required(VERSION 3.9.0)

# Fresco (in React Native) has a library with the name libimagepipeline.so. A library name that is
# different only in letter case replaces that library when the build runs on a file system that
# ignores case, such as macOS. Thus this name must stay different.
set(PACKAGE_NAME DeviceScanImagePipeline)
set(CMAKE_VERBOSE_MAKEFILE ON)
set(CMAKE_CXX_STANDARD 20)

# The JNI entry point, the Nitro Hybrid Object and the shared core. The same C++ files build for iOS.
add_library(${PACKAGE_NAME} SHARED
  src/main/cpp/cpp-adapter.cpp
  ../cpp/HybridImagePipeline.cpp
  ../cpp/HybridFrameDetector.cpp
  ../cpp/core/choose-outline.cpp
  ../cpp/core/codec.cpp
  ../cpp/core/detect.cpp
  ../cpp/core/enhance.cpp
  ../cpp/core/exif.cpp
  ../cpp/core/export-page.cpp
  ../cpp/core/filter.cpp
  ../cpp/core/image.cpp
  ../cpp/core/orientation.cpp
  ../cpp/core/pdf.cpp
  ../cpp/core/perspective.cpp
  ../cpp/core/photo.cpp
  ../cpp/core/preview.cpp
  ../cpp/core/process.cpp
  ../cpp/core/quality.cpp
  ../cpp/core/resize.cpp
  ../cpp/core/shadows.cpp
  ../cpp/core/sharpness.cpp
  ../cpp/core/test-photo.cpp
)

include(${CMAKE_SOURCE_DIR}/../nitrogen/generated/android/DeviceScanImagePipeline+autolinking.cmake)

include_directories(
  "src/main/cpp"
  "../cpp"
)

# The image core is slow without optimization (about 5 times slower with -O0). The debug build also
# uses -O2, so that the times in a development build are near the times of a release build.
target_compile_options(${PACKAGE_NAME} PRIVATE -O2)

find_library(LOG_LIB log)

target_link_libraries(
  ${PACKAGE_NAME}
  ${LOG_LIB}
  android
)
