/*
 * The Material Symbols (fonts.google.com/icons) a category can be shown with, in the order they are offered.
 * What they are called and found by: `symbols.…` in texts.json. The drawings: src/components/symbols.ts.
 */
export const SYMBOL_GROUPS = {
  food: 'cake bakery_dining cookie icecream local_cafe restaurant dinner_dining local_pizza lunch_dining fastfood kebab_dining ramen_dining rice_bowl soup_kitchen skillet outdoor_grill chef_hat egg nutrition grocery local_bar wine_bar sports_bar local_drink'.split(' '),
  out: 'nightlife celebration festival attractions theater_comedy movie music_note piano mic headphones museum palette image account_balance castle photo_camera local_library casino playing_cards sports_esports church mosque synagogue temple_buddhist'.split(' '),
  nature: 'park forest nature eco potted_plant local_florist grass psychiatry landscape beach_access waves water_drop sunny partly_cloudy_day cloud rainy ac_unit bedtime star_shine looks local_fire_department pets cruelty_free raven bug_report agriculture'.split(' '),
  sport: 'trophy sports_soccer sports_basketball sports_volleyball sports_tennis fitness_center self_improvement directions_run hiking pedal_bike skateboarding pool surfing sailing kayaking downhill_skiing golf_course toys extension brush camping'.split(' '),
  shops: 'shopping_bag shopping_cart storefront checkroom styler diamond redeem content_cut spa medical_services local_hospital local_pharmacy stethoscope dentistry psychology vaccines payments savings credit_card'.split(' '),
  home: 'home cottage apartment location_city chair bed light bathtub key work laptop_mac factory handyman construction build school science gavel balance code smart_toy'.split(' '),
  travel: 'location_on map footprint flag signpost explore public luggage hotel train tram subway directions_bus directions_car flight directions_boat rocket_launch local_gas_station local_parking wc'.split(' '),
  people: 'person group groups accessibility_new diversity_3 handshake volunteer_activism family_restroom child_care stroller elderly deceased candle favorite mood sentiment_dissatisfied thumb_up thumb_down'.split(' '),
  files: 'description article receipt_long book_2 menu_book history_edu newspaper sticky_note_2 mail package_2 call voicemail mobile chat campaign videocam tv radio podcasts event schedule folder'.split(' '),
  signs: 'star bookmark label lightbulb bolt question_mark priority_high warning block check_circle cancel lock visibility link circle square change_history'.split(' '),
}
export type SymbolGroup = keyof typeof SYMBOL_GROUPS
export const SYMBOLS: readonly string[] = Object.values(SYMBOL_GROUPS).flat()
