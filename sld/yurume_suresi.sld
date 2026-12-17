<?xml version="1.0" encoding="UTF-8"?>
<!-- Walking time in minutes, in three bands that match the population table (step 9): 0-5, 5-10, 10-15 minutes.
     "Within t minutes" there means value <= t, so each band includes its upper edge: 5.0 is in 0-5, 15.0 in 10-15.
     ColorMap type="intervals": an entry colours the values from the previous entry's quantity up to (not including)
     its own quantity; hence the upper edges are 5.00001, 10.00001, 15.00001 (Float32 has no value between 5 and
     5.00001 that a walk could produce in practice: 0.00001 min = 0.8 mm).
     One-hue ordinal ramp (dark = near), checked with the dataviz skill's validator in ordinal mode: monotone
     lightness, visible steps, hue spread 4 degrees, light band >= 2:1 against every basemap fill (2.56:1 ground
     #f3f2ef, 2.11:1 forest #d7e0d1). The light band (#519ced) is the lightest blue that still clears 2:1 on
     forest; the dark and middle bands are spaced in OKLab so that, as shown on the map (layer opacity 0.82 over
     the ground colour), neighbouring bands are 15.8 and 15.3 Delta E apart (the earlier #0e3d7e/#1b64be: 11.4
     and 14.0; 15 is where colours start to be told apart reliably).
     NoData (-1: over 15 minutes, unreachable, outside the study area) is fully transparent. -->
<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc"
  xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd">
 <NamedLayer><Name>yurume_suresi</Name>
  <UserStyle>
   <Title>Yürüme süresi (dakika, üç kuşak)</Title>
   <FeatureTypeStyle><Rule>
    <RasterSymbolizer>
     <Opacity>1.0</Opacity>
     <ColorMap type="intervals">
      <ColorMapEntry color="#000000" quantity="0"        opacity="0" label="NoData"/>
      <ColorMapEntry color="#002c60" quantity="5.00001"  label="0–5 dk"/>
      <ColorMapEntry color="#1460bc" quantity="10.00001" label="5–10 dk"/>
      <ColorMapEntry color="#519ced" quantity="15.00001" label="10–15 dk"/>
     </ColorMap>
    </RasterSymbolizer>
   </Rule></FeatureTypeStyle>
  </UserStyle>
 </NamedLayer>
</StyledLayerDescriptor>
