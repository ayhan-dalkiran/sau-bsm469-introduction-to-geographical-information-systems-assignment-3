<?xml version="1.0" encoding="UTF-8"?>
<!-- District borders with their names. Drawn as one image (ImageWMS) on the web page, so each name appears once. -->
<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc">
 <NamedLayer><Name>districts</Name>
  <UserStyle><FeatureTypeStyle>
   <Rule><Name>border</Name>
    <PolygonSymbolizer>
     <Stroke>
      <CssParameter name="stroke">#3d3d3d</CssParameter>
      <CssParameter name="stroke-width">1.5</CssParameter>
      <CssParameter name="stroke-dasharray">6 3</CssParameter>
     </Stroke>
    </PolygonSymbolizer>
   </Rule>
   <Rule><Name>label</Name>
    <MaxScaleDenominator>600000</MaxScaleDenominator>
    <TextSymbolizer>
     <Label><ogc:PropertyName>name</ogc:PropertyName></Label>
     <Font>
      <CssParameter name="font-family">DejaVu Sans</CssParameter>
      <CssParameter name="font-size">13</CssParameter>
      <CssParameter name="font-weight">bold</CssParameter>
     </Font>
     <LabelPlacement><PointPlacement><AnchorPoint><AnchorPointX>0.5</AnchorPointX><AnchorPointY>0.5</AnchorPointY></AnchorPoint></PointPlacement></LabelPlacement>
     <Halo><Radius>2.5</Radius><Fill><CssParameter name="fill">#ffffff</CssParameter></Fill></Halo>
     <Fill><CssParameter name="fill">#262626</CssParameter></Fill>
     <VendorOption name="goodnessOfFit">0.3</VendorOption>
    </TextSymbolizer>
   </Rule>
  </FeatureTypeStyle></UserStyle>
 </NamedLayer>
</StyledLayerDescriptor>
