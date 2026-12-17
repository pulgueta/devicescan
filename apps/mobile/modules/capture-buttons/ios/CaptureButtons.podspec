# A local Expo module of the app. It has no package.json, thus the values are here.
Pod::Spec.new do |s|
  s.name           = 'CaptureButtons'
  s.version        = '1.0.0'
  s.summary        = 'Uses the volume keys for capture.'
  s.description    = 'Sends one event when a capture button press ends.'
  s.license        = 'MIT'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVKit'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
