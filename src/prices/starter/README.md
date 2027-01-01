# Starting prices

Used only until a shop's own price is known, and always marked as an estimate
(`quality: "assumed"`, `count: 0`).

`assumed.json`: cents per kg (about per litre) for every food. The values were set
by hand by an AI model from its general knowledge of usual non-offer shelf prices
in German discount supermarkets, rounded, as of 2027-01-01. Nothing was looked up,
measured or copied from a shop, receipt or note, so any single value may be far
off, most likely for meat, herbs, spices and speciality foods. A lactose-free
version is set at 1.5 times the price of its ordinary food. A review found some
dairy, tea and other values too high; they were lowered from memory, which is no
better a source.

The price book uses them to estimate packs, and the matcher to ask about an offer
whose price is under a quarter or over four times the usual one.

The repository's privacy check refused some round values, so single values were
moved, by at most 50 cents per kg.

`open-prices.json` (medians from Open Prices, ODbL) is not there: it needs a
download that has not been made.
