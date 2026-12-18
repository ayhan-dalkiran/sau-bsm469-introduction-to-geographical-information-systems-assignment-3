<?xml version="1.0" encoding="UTF-8"?>
<!-- Basemap: buildings. Neutral greys only, so the blue walking-time heatmap stays the one coloured thing
     on the map. -->
<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc">
 <NamedLayer><Name>basemap_buildings</Name><UserStyle>
 <FeatureTypeStyle>
  <Rule><Name>building</Name><MaxScaleDenominator>25000</MaxScaleDenominator><PolygonSymbolizer><Fill><CssParameter name="fill">#dedcd8</CssParameter></Fill><Stroke><CssParameter name="stroke">#cfccc7</CssParameter><CssParameter name="stroke-width">0.5</CssParameter><CssParameter name="stroke-linecap">round</CssParameter><CssParameter name="stroke-linejoin">round</CssParameter></Stroke></PolygonSymbolizer></Rule>
 </FeatureTypeStyle>
 </UserStyle></NamedLayer>
</StyledLayerDescriptor>
