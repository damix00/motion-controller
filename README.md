# Bežični kontroler pokreta

## Opis sustava

Ideja projekta je izgradnja bežičnog kontrolera pokreta za igre, oblikom i načinom korištenja sličnog Wii kontroleru, temeljenog na Arduino Nano ESP32 mikrokontroleru. Kontroler se drži jednom rukom i upravlja se pokretima: pokazivanjem po ekranu, nagibom i zamasima (npr. mač, reket, palica). Uz pokrete kontroler ima analogni joystick i nekoliko tipki.

Pokreti se mjere IMU senzorom (akcelerometar i žiroskop). Orijentacija se računa na mikrokontroleru komplementarnim filterom koji kombinira podatke akcelerometra i žiroskopa te kompenzira drift žiroskopa (kalibracija pri pokretanju, ponovno centriranje tipkom). Pokazivač po ekranu računa se iz kutnih brzina žiroskopa (kao „air mouse”), a zamasi i udarci prepoznaju se iz naglih promjena akceleracije.

Kontroler se računalu predstavlja kao standardni Bluetooth (BLE HID) uređaj sastavljen od gamepada i miša: pokazivač pomiče kursor, a tipke, joystick i nagib šalju se kao gamepad. Zato radi u postojećim programima i igrama bez dodatnih upravljačkih programa (npr. preko Steama ili Gamepad API-ja u pregledniku). HID opisnik (report descriptor), format podataka i obrada ulaza vlastiti su. Uz HID sučelje kontroler nudi i vlastiti (custom) BLE servis preko kojeg web sučelje u pregledniku (Web Bluetooth) mijenja postavke kontrolera: kalibraciju, osjetljivost pokazivača, prag prepoznavanja zamaha, mrtvu zonu joysticka i svjetlinu LED-ica. Web sučelje također uživo prikazuje stanje tipki, joysticka i orijentacije kontrolera.

Kontroler korisniku daje povratnu informaciju običnim LED-icama (broj igrača i stanje veze) i zvukom. Uređaj se napaja iz Li-Po baterije (3,7 V, 2100 mAh) koja se puni preko USB-C priključka, a napon 3,3 V za elektroniku daje step-up/step-down pretvarač. Elektronika se lemi na univerzalnu pločicu (3×7 cm) i smješta u 3D printano kućište.

Driveri za senzor i ostale periferije pišu se samostalno, izravnim radom s registrima, bez gotovih biblioteka.

## Korištena oprema

| Stavka bodovanja                               | Predložena komponenta                                                                                                                                              | Napomena                                                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Mikrokontroler (15 bodova)                     | Arduino Nano ESP32 (ESP32-S3)                                                                                                                                      | Osnovna jedinica upravljanja, Bluetooth (BLE) za bežičnu komunikaciju                            |
| I2C / SPI / neobrađeni protokol (20 bodova)    | MPU6050 (I2C, modul GY-521) – akcelerometar i žiroskop                                                                                                             | Vlastiti I2C driver pisan preko registara                                                        |
| Senzori (15 bodova)                            | MPU6050 (3-osni akcelerometar + 3-osni žiroskop), analogni joystick modul (2 ADC kanala)                                                                           | Orijentacija komplementarnim filterom, pokazivač, prepoznavanje zamaha, mrtva zona joysticka     |
| Audio (5 bodova)                               | Pasivni piezo buzzer                                                                                                                                               | Tonovi preko PWM-a: spajanje, zamah/pogodak                                                      |
| Dodatni integrirani krugovi (20 bodova)        | MPU6050 (IMU), TP4056 punjač Li-ion baterije (USB-C, sa zaštitom), Pololu S9V11E2F3 step-up/step-down pretvarač 3,3 V                                              | Rad s više vanjskih čipova                                                                       |
| Dodatno – IoT mogućnost (20 bodova)            | Kontroler povezan s računalom preko Bluetootha (BLE HID + vlastiti BLE servis), web sučelje preko Web Bluetootha                                                   | Web: kalibracija, osjetljivost, prag zamaha, mrtva zona, svjetlina LED-ica i prikaz stanja uživo |
| Dodatno – 3D print (10 bodova)                 | Kućište kontrolera (dvije polovice), kapice tipki                                                                                                                  | Izduženi oblik za jednu ruku                                                                     |
| Dodatno – Vlastiti strujni krugovi (20 bodova) | Tranzistorski upravljački krug za piezo buzzer, predotpornici za LED-ice, napajanje Li-Po 3,7 V → TP4056 → pretvarač 3,3 V, sve zalemljeno na univerzalnoj pločici | Uz proračun svih komponenti                                                                      |
| UKUPNO                                         |                                                                                                                                                                    | 125 bodova                                                                                       |

Zaslon (15 bodova) i motor (10 bodova) nisu dio projekta.

### Ulazi kontrolera

| Ulaz                    | Količina | Spajanje                                                             |
| ----------------------- | -------- | -------------------------------------------------------------------- |
| IMU (MPU6050)           | 1        | I2C                                                                  |
| Analogni joystick modul | 1        | 2 ADC kanala (X/Y) + tipka u joysticku (GPIO)                        |
| Tipkala (pushbutton)    | 4        | GPIO s internim pull-up otpornikom; jedna tipka služi za centriranje |

### Izlazi kontrolera

| Izlaz        | Namjena                                         |
| ------------ | ----------------------------------------------- |
| 4 × LED      | Broj igrača, stanje veze; svjetlina preko PWM-a |
| Piezo buzzer | Zvučni signali                                  |

## Shema spajanja

_U izradi._

## Slika spojenog sustava

_U izradi._
