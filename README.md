# Item Image From Name (Foundry VTT Module)

Adds an `AI Image` button to item sheet header controls to generate item art from the current item name.

## Features

- Header button on item sheets (including modern header controls and tidy5e integration).
- Generates image from item name via OpenAI Images API.
- Saves generated image to the module data folder and updates `item.img` automatically.

## Settings

- **OpenAI API Token**
- **Prompt Template** (`{name}` placeholder supported)

## Compatibility

- Foundry VTT v12/v13
- DnD5e item sheets (and other sheets exposing item header controls)

## Notes

- Uses `gpt-image-1-mini` with `low` quality by default for lower cost.
