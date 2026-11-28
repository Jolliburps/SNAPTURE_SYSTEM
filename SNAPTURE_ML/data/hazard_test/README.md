# Hazard and comparison photo candidates

This collection supports evaluation of SNAPTURE's special-handling route. The labels come from the source datasets. Review them against SNAPTURE's expected outcomes before reporting performance. Keep the same object or source image in a single evaluation split. A photo records the visible item and cannot establish its contents or contamination.

| Folder | Source and contents |
| --- | --- |
| `trashbox/` | [TrashBox](https://github.com/nikhilvenkatkumsetty/TrashBox) syringe, medicine, aerosol-can, and e-waste categories. |
| `comparison/` | [TrashBox](https://github.com/nikhilvenkatkumsetty/TrashBox) glass, beverage cans, metal containers, and scrap metal. Review sharp or broken items before treating them as ordinary comparisons. |
| `trash_optimizer/` | [Trash Optimizer](https://huggingface.co/datasets/cpoisson/trash-optimizer-dataset) battery, car battery, light bulb, neon, and printer cartridge categories. Image rights vary in this source. The light bulb label includes different bulb types. |
| `taco/` | [TACO](https://github.com/pedropro/TACO) glass, food cans, scrap metal, aerosol containers, and batteries. Bounding boxes and available image-level licenses are recorded in the manifest. Group rows by `source_image_id`. |

Each source folder contains a `manifest.csv` with relative paths, original image URLs, and SHA-256 checksums. A comparison label identifies the visible object class. Assign the expected app route separately, especially for glass and aerosol containers. Review the original terms and image permissions before redistribution.
