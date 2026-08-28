# Third-party notices

Radiance combines original application code and visual design with the following third-party data. The repository's `LICENSE` applies only to original materials and does not replace these terms.

## NASA Black Marble

The light textures and city radiance metrics under `public/data/radiance/` are derived from NASA Black Marble VNP46A4 Collection 2 annual nighttime-light data for 2025.

- Source: [NASA Black Marble VNP46A4 Collection 2](https://www.earthdata.nasa.gov/data/catalog/lpcloud-vnp46a4-002)
- Use guidance: [NASA Earthdata Data Use and Citation Guidance](https://www.earthdata.nasa.gov/engage/open-data-services-software-policies/data-use-guidance)
- Changes: source tiles are quality-filtered, composited, reprojected into an equirectangular global grid, locally background-corrected for city metrics, colour-mapped, and resampled into browser textures.

NASA is acknowledged as the source. The derived presentation does not imply NASA endorsement.

## Global Human Settlement Layer and World Urbanization Prospects

The city catalogue is derived from `GHS_WUP_MTUC_GLOBE_R2025A V1.1`, produced by the European Commission Joint Research Centre in support of the United Nations World Urbanization Prospects 2025.

- Source: [GHSL Urban Centre Database 2025](https://human-settlement.emergency.copernicus.eu/ghs_wup2025.php)
- License: [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/)
- Use and citation guidance: [GHSL use conditions](https://human-settlement.emergency.copernicus.eu/GHSLhowToCite.php)
- Changes: 2025 urban-centre records are selected, reduced to fields used by the app, joined with derived radiance metrics, scored into comparative percentiles, ranked, and serialized as compact JSON.

The application also refers to [UN World Urbanization Prospects 2025](https://population.un.org/wup/) for the population framework and source context. United Nations names and boundary-related descriptions are reproduced for informational purposes and do not imply a position by the author.

## Software dependencies

JavaScript and Python dependencies retain the licenses and notices included with their respective packages. Their inclusion does not place the original Radiance code or design under those licenses.
