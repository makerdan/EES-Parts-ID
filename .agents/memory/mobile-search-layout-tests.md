---
name: Mobile Search layout in tests
description: Search tests default to the mobile layout, where New Search and the lower-confidence banner are intentionally absent from the main screen.
---
In Jest, Platform.OS is not "web", so SearchScreen renders the mobile layout. There, the results-header "Start a new search" button is replaced by the Advanced filters trigger, and the "N more matches available at X%" notice lives only inside the Advanced Filters modal (rendered as FilterPanel children).
**Why:** a deliberate design from the mobile filters modal move; tests written before it failed on every run.
**How to apply:** for New Search assertions, switch Platform.OS to "web" plus a wide useWindowDimensions; for the notice, open "Advanced filters" and make sure the FilterPanel mock renders its children.
