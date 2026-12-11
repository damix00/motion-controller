//
// Created by Damjan Pavličević on 27.11.2026.
//

// Private to mc_hal: ESP32-S3 GPIO and IO MUX registers.
// Source: ESP32-S3 Technical Reference Manual, "IO MUX and GPIO Matrix" register summary
// (cross-checked against esp-idf/components/soc/esp32s3/register/soc/gpio_reg.h and io_mux_reg.h).

#pragma once
#include <cstdint>

namespace mc::hal::gpio::regs {

// Turns a register address into something you can read from / assign to
inline volatile uint32_t& reg(uint32_t addr)
{
    return *reinterpret_cast<volatile uint32_t*>(addr);
}

// ---------- GPIO block ----------
constexpr uint32_t GPIO_BASE = 0x60004000;

// Pins 0-31 use the registers without "1", pins 32-48 use the "1" registers (bit = pin - 32)
constexpr uint32_t OUT_W1TS     = GPIO_BASE + 0x08;  // write 1 -> pin HIGH
constexpr uint32_t OUT_W1TC     = GPIO_BASE + 0x0C;  // write 1 -> pin LOW
constexpr uint32_t OUT1_W1TS    = GPIO_BASE + 0x14;
constexpr uint32_t OUT1_W1TC    = GPIO_BASE + 0x18;

constexpr uint32_t ENABLE_W1TS  = GPIO_BASE + 0x24;  // write 1 -> output enabled
constexpr uint32_t ENABLE_W1TC  = GPIO_BASE + 0x28;  // write 1 -> output disabled
constexpr uint32_t ENABLE1_W1TS = GPIO_BASE + 0x30;
constexpr uint32_t ENABLE1_W1TC = GPIO_BASE + 0x34;

constexpr uint32_t IN           = GPIO_BASE + 0x3C;  // read: current pin levels
constexpr uint32_t IN1          = GPIO_BASE + 0x40;

// GPIO matrix output select, one register per pin: FUNC0_OUT_SEL_CFG + 4 * n
constexpr uint32_t FUNC0_OUT_SEL_CFG = GPIO_BASE + 0x554;
constexpr uint32_t SIG_GPIO_OUT      = 0x100;        // OUT_SEL = 256: pin driven by the OUT register

constexpr uint32_t IO_MUX_BASE  = 0x60009000;
constexpr uint32_t IO_MUX_GPIO0 = IO_MUX_BASE + 0x04; // one register per pin: IO_MUX_GPIO0 + 4 * n

// Fields inside an IO MUX register
//
//   bit:  15 14 13 12 | 11 10 |  9 |  8 |  7 | 6 ... 0
//         -- [MCU_SEL ] [ DRV ]   IE   PU   PD   sleep-mode copies (we leave at 0)
//
// Two kinds of fields:
//
//  1. Single-bit flags (PD, PU, IE). The constant IS the bit already shifted into place:
//       FUN_IE = 1 << 9 = 0b0000'0010'0000'0000 = 0x200
//     Turn on:   value |=  FUN_IE;      // set bit 9, leave others alone
//     Turn off:  value &= ~FUN_IE;      // ~FUN_IE = all ones except bit 9
//     Test:      if (value & FUN_IE)    // nonzero if bit 9 is set
//
//  2. Multi-bit fields (DRV, MCU_SEL). Each has two constants:
//       _S = shift: the field's lowest bit position
//       _M = mask:  all of the field's bits set, already shifted into place
//     MCU_SEL is 3 bits wide at bits 12-14:
//       MCU_SEL_M = 7 << 12 = 0b0111'0000'0000'0000 = 0x7000
//     Write a value into the field (here: function 1 = GPIO):
//       value = (value & ~MCU_SEL_M)        // 1. clear bits 12-14
//             | (MCU_SEL_GPIO << MCU_SEL_S); // 2. put 1 there: 1 << 12 = 0x1000
//     Read the field back out:
//       uint32_t func = (value & MCU_SEL_M) >> MCU_SEL_S;   // -> 0..7
//
// Full example, the value reset() writes (GPIO, drive 2, no pulls, input off):
//     (1 << 12) | (2 << 10)  =  0x1000 | 0x0800  =  0x1800
//       bits:  0001 1000 0000 0000
//                 ^  ^^
//                 |  DRV = 10b = 2
//                 MCU_SEL = 001b = 1 (GPIO)
// Then set_pull(pin, Pull::Up) ORs in FUN_PU (0x100) -> 0x1900.
constexpr uint32_t FUN_PD        = 1u << 7;          // pull-down enable           (0x080)
constexpr uint32_t FUN_PU        = 1u << 8;          // pull-up enable             (0x100)
constexpr uint32_t FUN_IE        = 1u << 9;          // input enable               (0x200)
constexpr uint32_t FUN_DRV_S     = 10;               // drive strength, 2 bits (0-3) at bits 10-11
constexpr uint32_t FUN_DRV_M     = 3u << FUN_DRV_S;  //                            (0xC00)
constexpr uint32_t MCU_SEL_S     = 12;               // function select, 3 bits at bits 12-14
constexpr uint32_t MCU_SEL_M     = 7u << MCU_SEL_S;  //                            (0x7000)

constexpr uint32_t MCU_SEL_GPIO  = 1;                // function 1 = plain GPIO
constexpr uint32_t DRV_DEFAULT   = 2;                // ~20 mA, the reset default
                                                     // (0 ~5 mA, 1 ~10 mA, 2 ~20 mA, 3 ~40 mA)

}  // namespace mc::hal::gpio::regs
