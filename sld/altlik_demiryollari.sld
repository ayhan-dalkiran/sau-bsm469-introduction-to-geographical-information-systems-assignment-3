<?xml version="1.0" encoding="UTF-8"?>
<!-- Basemap: railways. Neutral greys only, so the blue walking-time heatmap stays the one coloured thing
     on the map (water is a cool grey, not blue). Generated once; edit freely. -->
<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc">
 <NamedLayer><Name>altlik_demiryollari</Name><UserStyle>
 <FeatureTypeStyle>
  <Rule><Name>tren</Name><ogc:Filter><ogc:And><ogc:PropertyIsEqualTo><ogc:PropertyName>sinif</ogc:PropertyName><ogc:Literal>tren</ogc:Literal></ogc:PropertyIsEqualTo><ogc:PropertyIsEqualTo><ogc:PropertyName>tunel</ogc:PropertyName><ogc:Literal>false</ogc:Literal></ogc:PropertyIsEqualTo></ogc:And></ogc:Filter><LineSymbolizer><Stroke><CssParameter name="stroke">#a9a9a9</CssParameter><CssParameter name="stroke-width">1.2</CssParameter><CssParameter name="stroke-linecap">round</CssParameter><CssParameter name="stroke-linejoin">round</CssParameter></Stroke></LineSymbolizer></Rule>
  <Rule><Name>rayli</Name><ogc:Filter><ogc:And><ogc:PropertyIsEqualTo><ogc:PropertyName>sinif</ogc:PropertyName><ogc:Literal>raylı</ogc:Literal></ogc:PropertyIsEqualTo><ogc:PropertyIsEqualTo><ogc:PropertyName>tunel</ogc:PropertyName><ogc:Literal>false</ogc:Literal></ogc:PropertyIsEqualTo></ogc:And></ogc:Filter><MaxScaleDenominator>200000</MaxScaleDenominator><LineSymbolizer><Stroke><CssParameter name="stroke">#b3b3b3</CssParameter><CssParameter name="stroke-width">1</CssParameter><CssParameter name="stroke-linecap">round</CssParameter><CssParameter name="stroke-linejoin">round</CssParameter><CssParameter name="stroke-dasharray">4 2</CssParameter></Stroke></LineSymbolizer></Rule>
 </FeatureTypeStyle>
 </UserStyle></NamedLayer>
</StyledLayerDescriptor>
