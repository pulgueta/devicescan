require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "ImagePipeline"
  s.version      = package["version"]
  s.summary      = package["description"]
  # CocoaPods requires a homepage. The app uses the pod from this folder, not from a remote source.
  s.homepage     = "https://nitro.margelo.com"
  s.license      = package["license"]
  s.authors      = "DeviceScan"
  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :path => "." }

  s.source_files = [
    # The Nitro Hybrid Object.
    "cpp/*.{hpp,cpp}",
    # The shared core and the vendored JPEG codec. The host tests in cpp/tests are not part of the app.
    "cpp/core/*.{hpp,cpp}",
    "cpp/vendor/stb/*.h",
    # Apple Vision document segmentation for the camera frames and the still photo. Only the iOS build
    # has it.
    "ios/*.{hpp,mm}",
  ]

  # System frameworks. Vision does the document segmentation on iOS. CoreGraphics gives the still photo
  # to Vision as a CGImage.
  s.frameworks = "Vision", "CoreVideo", "CoreGraphics"

  # The image core is slow without optimization (about 5 times slower with -O0). The Debug
  # configuration also uses -O2, so that the times in a development build are near the times of a
  # release build.
  s.pod_target_xcconfig = { "GCC_OPTIMIZATION_LEVEL" => "2" }

  load "nitrogen/generated/ios/ImagePipeline+autolinking.rb"
  add_nitrogen_files(s)

  s.dependency "React-jsi"
  s.dependency "React-callinvoker"
  install_modules_dependencies(s)
end
