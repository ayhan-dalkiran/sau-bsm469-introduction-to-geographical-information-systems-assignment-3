<?xml version="1.0" encoding="UTF-8"?>
<!-- Basemap: rivers and streams. Neutral greys only, so the blue walking-time heatmap stays the one coloured thing
     on the map (water is a cool grey, not blue). Generated once; edit freely. -->
<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc">
 <NamedLayer><Name>altlik_su_hatlari</Name><UserStyle>
 <FeatureTypeStyle>
  <Rule><Name>nehir</Name><ogc:Filter><ogc:PropertyIsEqualTo><ogc:PropertyName>sinif</ogc:PropertyName><ogc:Literal>river</ogc:Literal></ogc:PropertyIsEqualTo></ogc:Filter><LineSymbolizer><Stroke><CssParameter name="stroke">#c3ccd4</CssParameter><CssParameter name="stroke-width">1.6</CssParameter><CssParameter name="stroke-linecap">round</CssParameter><CssParameter name="stroke-linejoin">round</CssParameter></Stroke></LineSymbolizer></Rule>
  <Rule><Name>dere</Name><ogc:Filter><ogc:PropertyIsEqualTo><ogc:PropertyName>sinif</ogc:PropertyName><ogc:Literal>stream</ogc:Literal></ogc:PropertyIsEqualTo></ogc:Filter><MaxScaleDenominator>50000</MaxScaleDenominator><LineSymbolizer><Stroke><CssParameter name="stroke">#c9d1d8</CssParameter><CssParameter name="stroke-width">1</CssParameter><CssParameter name="stroke-linecap">round</CssParameter><CssParameter name="stroke-linejoin">round</CssParameter></Stroke></LineSymbolizer></Rule>
  <Rule><Name>kanal</Name><ogc:Filter><ogc:PropertyIsEqualTo><ogc:PropertyName>sinif</ogc:PropertyName><ogc:Literal>canal</ogc:Literal></ogc:PropertyIsEqualTo></ogc:Filter><MaxScaleDenominator>100000</MaxScaleDenominator><LineSymbolizer><Stroke><CssParameter name="stroke">#c3ccd4</CssParameter><CssParameter name="stroke-width">1.2</CssParameter><CssParameter name="stroke-linecap">round</CssParameter><CssParameter name="stroke-linejoin">round</CssParameter></Stroke></LineSymbolizer></Rule>
 </FeatureTypeStyle>
 </UserStyle></NamedLayer>
</StyledLayerDescriptor>
