# ESP-IDF project for the motion controllers firmware.
# Requires the ESP-IDF environment (IDF_PATH and toolchain on PATH),
# e.g. by sourcing $IDF_PATH/export.sh, or via CLion's toolchain environment file.
cmake_minimum_required(VERSION 3.16)

if(NOT DEFINED ENV{IDF_PATH})
    message(FATAL_ERROR
        "IDF_PATH is not set. Source $IDF_PATH/export.sh first "
        "(in CLion: Settings > Build, Execution, Deployment > Toolchains > Add environment > From file).")
endif()

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(motion_controllers)
