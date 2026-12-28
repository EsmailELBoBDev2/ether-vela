find_package(Apmf REQUIRED)
find_package(Kepler REQUIRED)

kepler_add_idl_import_library(vela-guide-idl
  PACKAGES
  com.amazon.kepler.uitoolkit.graphics
  com.amazon.kepler.uitoolkit.react
  com.amazon.kepler.uitoolkit.view
  com.amazon.kepler.input.events
)

kepler_add_library(vela-guide SHARED
  engine/GuideEngine.cpp
  kepler/AutoLinkInit.cpp
  kepler/GuideDrawing.cpp
)
target_compile_features(vela-guide PRIVATE cxx_std_17)
target_link_libraries(vela-guide PRIVATE vela-guide-idl)
set_target_properties(vela-guide PROPERTIES PREFIX "" OUTPUT_NAME "org.vela.vega.guide")
kepler_install_components(vela-guide IN_PROCESS "/org.vela.vega.guide")
