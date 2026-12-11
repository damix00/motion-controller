//
// Created by Damjan Pavličević on 27.11.2026.
//

#pragma once
#include <cstdint>

namespace mc::hal::gpio {

enum class Mode { Input, Output };
enum class Pull { None, Up, Down };

// Passing a pin that doesn't exist on the ESP32-S3 (22-25), is wired to the flash chip (26-32)
// or is above 48 triggers an assert: the program stops and prints where it happened.

void reset(uint8_t pin);                 // output off, level LOW, plain GPIO, no pulls, input off
void set_mode(uint8_t pin, Mode mode);
void set_pull(uint8_t pin, Pull pull);
void write(uint8_t pin, bool level);
bool read(uint8_t pin);

}  // namespace mc::hal::gpio
