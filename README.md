# Bežični kontroler pokreta

## Opis sustava

Ideja projekta je izgradnja bežičnog kontrolera pokreta za igre, oblikom i načinom korištenja sličnog Wii kontroleru, temeljenog na Arduino Nano ESP32 mikrokontroleru. Kontroler se drži jednom rukom i upravlja se pokretima: pokazivanjem po ekranu, nagibom i zamasima (npr. mač, reket, palica). Uz pokrete kontroler ima analogni joystick i nekoliko tipki.

Pokreti se mjere IMU senzorom (akcelerometar i žiroskop). Orijentacija se računa na mikrokontroleru komplementarnim filterom koji kombinira podatke akcelerometra i žiroskopa te kompenzira drift žiroskopa (kalibracija pri pokretanju, ponovno centriranje tipkom).

Programi (igre, web sučelje) se sami spajaju na kontroler, pretplaćuju se na notifikacije sa stanjem kontrolera (orijentacija, tipke, joystick, događaji zamaha) i pisanjem u karakteristike šalju naredbe i postavke. Web sučelje u pregledniku (Web Bluetooth) preko istog servisa mijenja postavke kontrolera: kalibraciju, osjetljivost.... te uživo prikazuje stanje tipki, joysticka i orijentacije kontrolera.

Firmware kontrolera piše se u C++-u na ESP-IDF frameworku (bez Arduino biblioteka) i koristi FreeRTOS. Posao je podijeljen u zasebne FreeRTOS taskove (npr. čitanje senzora i računanje orijentacije, BLE komunikacija, povratna informacija LED-icom i zvukom) koji razmjenjuju podatke preko redova (queue) i drugih FreeRTOS mehanizama sinkronizacije.

Kontroler korisniku daje povratnu informaciju LED-icom i zvukom. Uređaj se napaja iz Li-Po baterije (3,7 V, 2100 mAh) koja se puni preko USB-C priključka, a napon 3.3 V za elektroniku daje step-up/step-down pretvarač. Elektronika se lemi na univerzalnu pločicu i smješta u 3D printano kućište.

## Korištena oprema

| Stavka bodovanja                               | Predložena komponenta                                                                                                 | Napomena                                                                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Mikrokontroler (15 bodova)                     | Arduino Nano ESP32 (ESP32-S3)                                                                                         | Osnovna jedinica upravljanja, Bluetooth (BLE) za bežičnu komunikaciju                            |
| I2C / SPI / neobrađeni protokol (20 bodova)    | MPU6050 (I2C, modul GY-521) – akcelerometar i žiroskop                                                                | Vlastiti I2C driver pisan preko registara                                                        |
| Senzori (15 bodova)                            | MPU6050 (3-osni akcelerometar + 3-osni žiroskop), analogni joystick modul (2 ADC kanala)                              | Orijentacija komplementarnim filterom, prepoznavanje zamaha, mrtva zona joysticka     |
| Audio (5 bodova)                               | Pasivni piezo buzzer                                                                                                  | Tonovi preko PWM-a: spajanje, zamah/pogodak                                                      |
| Dodatni integrirani krugovi (20 bodova)        | MPU6050 (IMU), TP4056 punjač Li-ion baterije (USB-C, sa zaštitom), Pololu S9V11E2F3 step-up/step-down pretvarač 3,3 V | Rad s više vanjskih čipova                                                                       |
| Dodatno – IoT mogućnost (20 bodova)            | Kontroler povezan s računalom preko Bluetootha, web sučelje preko Web Bluetootha   | Web: kalibracija, osjetljivost, prag zamaha, mrtva zona, svjetlina LED-ica i prikaz stanja uživo |
| Dodatno – 3D print (10 bodova)                 | Kućište kontrolera                                                                                                    | Izduženi oblik za jednu ruku                                                                     |
| Dodatno – Vlastiti strujni krugovi (20 bodova) | Napajanje Li-Po 3,7 V → TP4056 → pretvarač 3,3 V                                                                      | Uz proračun svih komponenti                                                                      |
| UKUPNO                                         |                                                                                                                       | 125 bodova                                                                                       |
