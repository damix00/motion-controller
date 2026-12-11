//
// Created by Damjan Pavličević on 27.11.2026.
//

#include "mc_hal/gpio.h"
#include "gpio_regs.h"

#include <cassert>

namespace mc::hal::gpio {

using namespace regs;

namespace {

// GPIO22-25 don't exist on the ESP32-S3; GPIO26-32 belong to the flash chip
// (touching them crashes the program).
bool usable(uint8_t pin)
{
    return pin <= 48 && !(pin >= 22 && pin <= 32);
}

// Every register address (and bit) for one pin
struct PinRegs {
    uint32_t out_set, out_clr;
    uint32_t en_set, en_clr;
    uint32_t in;
    uint32_t mask;
    uint32_t io_mux;
    uint32_t out_sel;

    explicit PinRegs(uint8_t pin)
    {
        assert(usable(pin) && "invalid GPIO pin (22-32 or > 48)");

        if (pin < 32) {
            out_set = OUT_W1TS;  out_clr = OUT_W1TC;
            en_set  = ENABLE_W1TS; en_clr = ENABLE_W1TC;
            in = IN;  mask = 1u << pin;
        } else {
            out_set = OUT1_W1TS;  out_clr = OUT1_W1TC;
            en_set  = ENABLE1_W1TS; en_clr = ENABLE1_W1TC;
            in = IN1;  mask = 1u << (pin - 32);
        }
        io_mux  = IO_MUX_GPIO0 + 4u * pin;
        out_sel = FUNC0_OUT_SEL_CFG + 4u * pin;
    }
};

}  // namespace

void reset(uint8_t pin)
{
    const PinRegs r(pin);

    reg(r.en_clr)  = r.mask;                     // 1. stop driving the pin
    reg(r.out_clr) = r.mask;                     // 2. remembered output level = LOW
    reg(r.out_sel) = SIG_GPIO_OUT;               // 3. disconnect any peripheral
    reg(r.io_mux)  = (MCU_SEL_GPIO << MCU_SEL_S) // 4. GPIO function,
                   | (DRV_DEFAULT  << FUN_DRV_S);//    default drive, no pulls, input off
}

void set_mode(uint8_t pin, Mode mode)
{
    const PinRegs r(pin);

    // Change only the function and input-enable fields; keep pulls and drive strength.
    // Read-modify-write: copy the register, edit the copy, write it back once.
    uint32_t mux = reg(r.io_mux);
    mux = (mux & ~MCU_SEL_M)                     // clear bits 12-14 (e.g. 0x1900 -> 0x0900)
        | (MCU_SEL_GPIO << MCU_SEL_S);           // set function 1    (0x0900 -> 0x1900)

    if (mode == Mode::Input) {
        reg(r.io_mux) = mux | FUN_IE;            // set bit 9: input buffer on, so IN shows the real level
        reg(r.en_clr) = r.mask;                  // output off
    } else {
        reg(r.io_mux)  = mux & ~FUN_IE;          // clear bit 9, all other bits unchanged
        reg(r.out_sel) = SIG_GPIO_OUT;           // pin follows our OUT register
        reg(r.en_set)  = r.mask;                 // output on
    }
}

void set_pull(uint8_t pin, Pull pull)
{
    const PinRegs r(pin);

    // FUN_PU | FUN_PD = 0x180 (bits 7 and 8); ~ of that clears exactly those two bits.
    // Clearing both first means up and down can never be on at the same time.
    uint32_t mux = reg(r.io_mux) & ~(FUN_PU | FUN_PD);  // e.g. we0x1980 -> 0x1800
    if (pull == Pull::Up)   mux |= FUN_PU;              //      0x1800 -> 0x1900
    if (pull == Pull::Down) mux |= FUN_PD;              //      0x1800 -> 0x1880
    reg(r.io_mux) = mux;
}

void write(uint8_t pin, bool level)
{
    const PinRegs r(pin);
    reg(level ? r.out_set : r.out_clr) = r.mask;
}

bool read(uint8_t pin)
{
    const PinRegs r(pin);
    return (reg(r.in) & r.mask) != 0;
}

}  // namespace mc::hal::gpio
