# A local Expo module of the app. It has no package.json, thus the values are here.
Pod::Spec.new do |s|
  s.name           = 'DocumentImport'
  s.version        = '1.0.0'
  s.summary        = 'Reads PDF files and HEIF images.'
  s.description    = 'Writes a PDF page or a HEIF image to a JPEG file.'
  s.license        = 'MIT'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'PDFKit', 'ImageIO', 'UniformTypeIdentifiers'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
