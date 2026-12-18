<?xml version="1.0" encoding="UTF-8"?>
<!-- Services for WMS clients such as QGIS: small dark points, hand-added ones (source = 'manual') larger and
     orange, so edits are easy to spot. The web page draws the same layer itself from WFS. -->
<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc">
 <NamedLayer><Name>services</Name>
  <UserStyle><FeatureTypeStyle>
   <Rule><Name>osm</Name>
    <ogc:Filter><ogc:PropertyIsEqualTo><ogc:PropertyName>source</ogc:PropertyName><ogc:Literal>osm</ogc:Literal></ogc:PropertyIsEqualTo></ogc:Filter>
    <PointSymbolizer><Graphic><Mark><WellKnownName>circle</WellKnownName>
     <Fill><CssParameter name="fill">#262626</CssParameter></Fill>
     <Stroke><CssParameter name="stroke">#ffffff</CssParameter><CssParameter name="stroke-width">1</CssParameter></Stroke>
    </Mark><Size>7</Size></Graphic></PointSymbolizer>
   </Rule>
   <Rule><Name>manual</Name>
    <ogc:Filter><ogc:PropertyIsEqualTo><ogc:PropertyName>source</ogc:PropertyName><ogc:Literal>manual</ogc:Literal></ogc:PropertyIsEqualTo></ogc:Filter>
    <PointSymbolizer><Graphic><Mark><WellKnownName>circle</WellKnownName>
     <Fill><CssParameter name="fill">#f47230</CssParameter></Fill>
     <Stroke><CssParameter name="stroke">#ffffff</CssParameter><CssParameter name="stroke-width">1.5</CssParameter></Stroke>
    </Mark><Size>10</Size></Graphic></PointSymbolizer>
   </Rule>
  </FeatureTypeStyle></UserStyle>
 </NamedLayer>
</StyledLayerDescriptor>
