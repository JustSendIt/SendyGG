# Every wardrobe item as a recipe: a slot template, its shape parameters and colours, and (from the catalogue)
# its tier, whose finish sets what it is made of and how it is trimmed (common felt and paper ... cosmic holo,
# neon, gems and an orbit of sparkles). build_all() turns each recipe into models/wardrobe/<id>.glb and
# img/wardrobe/<id>.png and leaves a build record for the manifest.
#   recipe: id → (template, {stuff, trim, view, ...template parameters})
#   stuff / trim override the tier's materials (a "Paper" hat is paper at any tier); view is the icon's (yaw, pitch).
from wkit import *
import t_head as H
import t_face as E
import t_body as B
import t_hand as K
import t_pet as P
import t_feet as T
import t_newyear as N

RECIPES = {}


def r(id_, fn, **p):
    if id_ in RECIPES:
        raise SystemExit(f'recipe {id_} twice')
    RECIPES[id_] = (fn, p)


# ================================================================ head (70)
r(1, H.shako, stuff='felt', body='navy', band_='red', badge='yellow', plume='red', visor='black')                 # Toy Soldier Cap
r(4, H.beanie, stuff='yarn', main='white', stripe='sky', cuff='sky', pom_='white', flaps=True, emblem_='star4', emblem_col='white')  # Snow Fort Cap
r(7, H.dixie, main='white', band_='navy', star='gold')                                                           # Sailor Toy Cap
r(10, H.bicorne, stuff='paper', main='navy', trim='gold', cockade='red')                                          # Paper Admiral Hat
r(21, H.cowl, main='royal', trim='red', mark='S', mark_col='lime', fins='red')                                     # Captain Send Mask
r(24, H.helmet, main='silver', stuff='tin', trim='gold', wings='white', bolt='yellow')                               # Thunder Toy Helmet
r(27, H.hair, style='spiky', main='orange', accent='yellow')                                                       # Spiky Toy Hair
r(30, H.hair, style='slick', main='cocoa', accent='brown', view=(35, 10))                                                        # Slick Toy Hair
r(33, H.hair, style='floof', main='lavender', accent='white')                                                      # Founder Floof Hair
r(39, H.mask_up, kind='fox', main='white', mark='red', string='red')                                               # Paper Fox Mask
r(42, H.mask_up, kind='eagle', main='brown', second='white', mark='ink', string='brown')                           # Paper Eagle Mask
r(45, H.mask_up, kind='ape', main='cocoa', second='tan', string='ink')                                             # Rubber Ape Mask
r(48, H.hair, style='neon_mohawk', main='ink', n=9)                                                                # Neon Mohawk
r(52, H.jelly_brain, main='violet', galaxy=True)                                                                   # Galaxy Jelly Brain
r(59, H.brimmed, kind='fedora', main='charcoal', band_='black', stuff='felt')                                      # Secret Agent Fedora
r(60, H.cone_hat, stuff='paper', main='royal', stars=4, star_col='yellow', brim_=0.48, bend=-0.16, tip='star', tip_col='yellow')  # Paper Wizard Hat
r(61, H.cone_hat, main='navy', stars=6, star_col='lemon', brim_=0.5, bend=-0.2, band_='cyan', tip='star', tip_col='lemon')          # Starry Wizard Hat
r(62, H.cone_hat, main='purple', stars=3, star_col='gold', brim_=0.52, bend=-0.22, band_='gold', comet=True, tip='star', tip_col='gold')  # Comet Wizard Hat
r(63, H.cone_hat, main='indigo', stars=6, star_col='aqua', brim_=0.54, bend=-0.24, band_='magenta', planets=True, tip='star', tip_col='white')  # Cosmic Wizard Hat
r(67, H.brimmed, kind='sun', main='straw', band_='red', stuff='straw', extra=('pink', 'yellow', 'white'))          # Straw Sun Hat
r(71, H.cone_hat, main='red', stuff='felt', brim_=0, fur='white', tip='pom', tip_col='white', h=0.55, bend=0.05, flop=0.28)  # Holiday Pom Hat
r(72, H.hair, style='combover', main='brown', accent='cocoa')                                                      # Slick Comb-Over
r(77, H.beanie, stuff='yarn', main='orange', cuff='orange', pom_=None, emblem_='circle', emblem_col='gold')        # Orange Coin Beanie
r(80, H.headband, kind='bandana', main='red', pattern='lemon', view=(40, 12))                                                     # Noodle Bandana
r(84, H.brimmed, kind='top', main='black', band_='magenta')                                                        # Top Hat
r(87, H.helmet, main='yellow', stuff='plastic', trim='orange', lamp='lemon', stripe='orange')                      # Headlamp Helmet
r(90, H.cone_hat, stuff='felt', main='sky', stripes='white', brim_=0, fur='white', tip='pom', tip_col='white', h=0.6, bend=0.08, flop=0.34, r0=0.33)  # Nightcap
r(94, H.headband, kind='sweat', main='white', stripe='red')                                                        # Sweatband
r(97, H.brimmed, kind='pillbox', main='pink', band_='magenta', trim='gold')                                        # Pillbox Hat
r(101, H.cone_hat, stuff='paper', main='plum', brim_=0.56, bend=0.12, flop=0.1, band_='lime', buckle='gold', h=0.6)  # Paper Witch Hat
r(104, H.helmet, main='white', stuff='gloss', trim='cyan', fins='red', port='aqua', stripe='red')                 # Rocket Mage Helmet
r(108, H.beanie, stuff='yarn', main='teal', stripe='lemon', cuff='teal', pom_='lemon', stripes=4)                  # Striped Knit Hat
r(111, H.hood, kind='lab', main='white', trim='yellow')                                                            # Lab Hood
r(124, H.misc_head, kind='soda')                                                                                    # Soda Hat
r(127, H.horns, kind='dragon', main='lime', band_='green', spikes='yellow', stuff='felt')                          # Felt Dragon Horns
r(129, H.horns, kind='pointy', main='red', band_='black', stuff='felt')                                            # Pointy Felt Horns
r(132, H.ballcap, main='blue', bill='white', mark='hex', mark_col='yellow')                                        # Hexagon Cap
r(135, H.ballcap, main='white', bill='royal', mark='tick', mark_col='green')                                       # Ballot Cap
r(138, H.crown, kind='paper', main='pink')                                                                          # Paper Tiara
r(140, H.hair, style='curls', main='caramel', accent='pink', view=(55, 8))                                                       # Princess Curls
r(141, H.hair, style='locks', main='goldL', accent='gold', view=(120, 8))                                                         # Golden Locks
r(143, H.crown, kind='tiny', main='gold', gems=('red', 'sky'))                                                     # Tiny Toy Crown
r(145, H.crown, kind='royal', main='gold', velvet='red')                                                           # Royal Toy Crown
r(157, H.hair, style='puff', main='cocoa', accent='lime')                                                          # Lil Rocket Puff Hair
r(166, H.helmet, main='red', stuff='gloss', trim='black', visor='ink', stripe='white')                             # Biker Helmet
r(171, H.mask_up, kind='smiley', main='yellow', string='ink')                                                      # Smiley Mask
r(178, H.hair, style='mohawk', main='pink', accent='magenta', n=7)                                                 # Mohawk
r(181, H.misc_head, kind='pirate')                                                                                  # Paper Pirate Hat
r(186, H.headband, kind='band', main='red', knot=True, view=(150, 10))                                                             # Red Headband
r(188, H.brimmed, kind='cowboy', main='tan', band_='brown', stuff='felt', trim='silver')                           # Cowpoke Hat
r(192, H.hood, kind='poncho', main='orange', trim='teal', extra='yellow')                                          # Poncho Hood
r(195, H.hood, kind='sage', main='sky', trim='white')                                                              # Sky Sage Hood
r(199, H.ballcap, main='red', bill='yellow', mark='burger', mark_col='orange', visor_only=True)                    # Burger Crew Cap
r(202, H.hair, style='topknot', main='charcoal', accent='red', view=(40, 10))                                                          # Top Knot
r(205, H.misc_head, kind='lizard', main='green', spikes='yellow', spots='lime')                                    # Lizard Hat
r(212, H.helmet, main='silver', stuff='tin', trim='steel', rivets=True, window='steel', antenna='red')             # Tin Astronaut Helmet
r(215, H.bubble, glass_='ice', collar='cyan', trim='silver')                                                       # Bubble Space Helmet
r(224, H.hair, style='ponytail', main='brown', accent='pink', stuff='felt', view=(115, 8))                                        # Ponytail
r(230, H.helmet, main='grey', stuff='felt', trim='brown', horns='cream', low=-0.1)                                 # Horned Helmet
r(232, H.misc_head, kind='feathered', main='green', band='brown', feather='red')                                   # Feathered Cap
r(234, H.misc_head, kind='flowers', cols=('pink', 'white', 'yellow'), view=(-60, 8))                                              # Flower Hairpins
r(240, H.hair, style='yarn', main='red', accent='scarlet', stuff='yarn', view=(50, 8))                                           # Red Yarn Hair
r(241, H.helmet, main='silver', stuff='chrome', trim='gold', crenel=True, plume='red', neck=True)                  # Castle Helm
r(245, H.helmet, main='ink', trim='gold', crest='gold', neck=True)                                                 # Samurai Toy Helmet
r(261, H.brimmed, kind='beret', main='red', trim='gold', stuff='felt')                                             # Artist Beret
r(268, H.hair, style='wavy', main='brown', accent='caramel', stuff='felt', view=(40, 8))                                         # Wavy Hair
r(274, H.jelly_brain, main='pink', galaxy=False)                                                                   # Jelly Brain
r(278, H.hair, style='blocks', main='brown', accent='cocoa', stuff='plastic')                                      # Builder Hair
r(285, H.misc_head, kind='bloop', main='aqua')                                                                      # Bloop Hat
r(302, H.hair, style='blockcurls', main='caramel', accent='brown', stuff='plastic')                                 # Builder Curls


# ================================================================ eyes (32)
r(14, E.eyecaps, kind='buttons', main='lavender', second='ink')                                                   # Sleepy Button Eyes
r(36, E.glasses, shape='diamond', frame='silver', lens='dia', fstuff='plastic', r=0.21)                           # Diamond Lens Glasses
r(49, E.glasses, shape='rect', frame='black', lens='ink', lens_stuff='tinted', extra='line', extra_col='lime')    # Coder Shades
r(53, E.eyecaps, kind='marble', main='aqua')                                                                       # All-Seeing Marble Eyes
r(57, E.glasses, shape='rect', frame='black', lens='ink', lens_stuff='tinted', r=0.2, w=0.03)                     # Secret Agent Shades
r(66, E.goggles, cup='violet', cstuff='felt', lens='lemon', strap='purple', stars='yellow', rivets=False)          # Wizard Goggles
r(73, E.glasses, shape='square', frame='gold', fstuff='gold', lens='ice', w=0.025)                                 # Square Specs
r(86, E.monocle, rim='brass', chain='brass')                                                                       # Brass Monocle
r(117, E.glasses, shape='rect', frame='black', fstuff='plastic', lens='ink', lens_stuff='tinted', w=0.045)        # Cool Shades
r(155, E.glasses, shape='rocket', frame='red', lens='orange', lens_stuff='tinted', r=0.18, extra='sparkle')       # Lil Rocket Shades
r(159, E.goggles, cup='brass', cstuff='tin', lens='aqua', strap='brown')                                           # Brass Goggles
r(162, E.vr_box, main='kraft', strap='black', lens='aqua')                                                         # Cardboard VR Headset
r(168, E.glasses, shape='aviator', frame='gold', fstuff='gloss', lens='forest', lens_stuff='tinted', w=0.022)      # Aviators
r(174, E.eyecaps, kind='code', glow_='green')                                                                      # Green Code Eyes
r(175, E.eyecaps, kind='robo', glow_='red')                                                                        # Robo Eye
r(184, E.eyecaps, kind='patch')                                                                                    # Eye Patch
r(203, E.glasses, shape='oval', frame='pink', lens='rose', lens_stuff='tinted')                                   # Tinted Shades
r(206, E.glasses, shape='rect', frame='black', lens='ink', lens_stuff='tinted', extra='chart', extra_col='lime')  # Number-Go-Up Shades
r(209, E.eyecaps, kind='lizard', main='yellow', second='green')                                                   # Lizard Eyes
r(219, E.eyecaps, kind='brows', main='snow')                                                                       # Bushy Eyebrows
r(222, E.eyecaps, kind='radar')                                                                                    # Radar Eyes
r(233, E.eyecaps, kind='sparkle', main='pink')                                                                     # Sparkle Eyes
r(249, E.glasses, shape='rect', frame='white', fstuff='card', lens='red', lens2='cyan', lens_stuff='tinted')       # 3D Glasses
r(253, E.goggles, cup='yellow', cstuff='plastic', lens='ice', lens_stuff='glass', strap='black', wrap=True)        # Safety Goggles
r(257, E.goggles, cup='charcoal', cstuff='rubber', lens='orange', strap='orange')                                  # Workshop Goggles
r(265, E.eyecaps, kind='stars', main='lemon')                                                                      # Starry Eyes
r(275, E.eyecaps, kind='jelly', main='mint', second='teal')                                                        # Jelly Eyes
r(279, E.eyecaps, kind='blocks', main='white', second='lime')                                                      # Block Eyes
r(283, E.eyecaps, kind='laser', glow_='red')                                                                       # Laser Scanners
r(286, E.glasses, shape='half', frame='gold', fstuff='plastic', lens='ice', r=0.17, w=0.022, extra='chain', extra_col='gold')  # Granny Glasses
r(289, E.glasses, shape='square', frame='black', lens='ink', lens_stuff='tinted', w=0.07, r=0.21)                 # Bold Shades
r(290, E.glasses, shape='round', frame='royal', lens='ice', extra='stripes', extra_col='white', w=0.045)           # Stripe Glasses

# ================================================================ face (26)
r(13, E.beard, kind='wizard', main='white', second='snow', stuff='cotton')                                         # Cotton Wizard Beard
r(18, E.face_mask, kind='hero', main='royal')                                                                      # Sendy Hero Mask
r(55, E.side_bits, kind='headset', main='black', second='charcoal')                                                # Secret Agent Headset
r(136, E.ears, kind='elf', main='mint', second='pink', stuff='felt', view=(50, 6))                                # Felt Elf Ears
r(142, E.moustache, kind='curly', main='cocoa', stuff='felt')                                                      # Curly Moustache
r(153, E.beard, kind='rocket_goatee', main='cocoa', second='brown')                                                # Lil Rocket Goatee
r(169, E.moustache, kind='horseshoe', main='charcoal')                                                             # Horseshoe Moustache
r(176, E.mouth_bits, kind='burp', view=(60, 6))                                                                    # Rainbow Burp
r(179, E.chops, main='brown', stuff='fur', view=(45, 4))                                                           # Mutton Chops
r(200, E.side_bits, kind='headphones', main='orange', second='charcoal')                                           # Headphones
r(220, E.beard, kind='wisdom', main='snow', second='lavender')                                                     # Beard of Wisdom
r(223, E.side_bits, kind='signal', main='charcoal', second='black', glow_='lime', view=(-40, 6))                  # Signal Headset
r(227, E.beard, kind='forked', main='orange', second='red', stuff='felt')                                          # Forked Beard
r(238, E.side_bits, kind='studs', main='pink', second='yellow', view=(-60, 4))                                    # Flower Studs
r(254, E.cheek_bits, kind='bandage', main='tan', second='cream')                                                   # Bandage
r(266, E.beard, kind='cloud', main='white', second='sky')                                                          # Cloud Beard
r(269, E.side_bits, kind='earrings', main='yellow', second='pink', view=(-55, 4))                                 # Plastic Earrings
r(276, E.mouth_bits, kind='tongue', main='pink', second='magenta', view=(40, 4))                                   # Jelly Tongue
r(280, E.beard, kind='goatee', main='charcoal', second='charcoal')                                                  # Goatee
r(282, E.mouth_bits, kind='fangs', main='white', second='red')                                                     # Plastic Fangs
r(287, E.cheek_bits, kind='freckles', main='caramel')                                                              # Freckles
r(291, E.mouth_bits, kind='braces', second='cyan')                                                                 # Braces
r(293, E.cheek_bits, kind='garland', view=(20, 14))                                                                # Flower Garland
r(294, E.mouth_bits, kind='gum', main='pink', view=(35, 4))                                                        # Bubble Gum
r(296, E.face_mask, kind='party', main='magenta', trim='gold', feather='violet')                                   # Party Mask
r(298, E.mouth_bits, kind='cute', main='pink', second='magenta')                                                   # Cute Mouth


# ================================================================ body (73)
G = B.garment
r(2, B.pants, main='navy', stuff='felt', belt='white', buckle='yellow', stripe='red', pockets=False, view=(200, -10))                 # Toy Soldier Pants
r(5, B.pants, main='sky', stuff='cloth', belt='white', buckle='silver', quilt=1, pockets=False, cuffs='white', view=(200, -10))       # Snow Fort Pants
r(8, G, kind='jacket', main='white', trim='navy', sailor='navy', kerchief='red', buttons=2, button_col='gold')        # Sailor Toy Jacket
r(11, G, kind='coat', main='navy', stuff='paper', trim='gold', epaulettes='gold', buttons=4, button_col='gold', collar='high', neck='open')  # Paper Admiral Coat
r(15, G, kind='shirt', main='white', second='red', third='cherry', pattern='check', n=12, collar='fold', buttons=2, button_col='white')  # Red Picnic Shirt
r(16, G, kind='shirt', main='white', second='sky', third='royal', pattern='check', n=12, collar='fold', buttons=2, button_col='white')  # Blue Picnic Shirt
r(19, G, kind='tee', main='lime', trim='ink', emblem='shield', emblem_col='ink', emblem2='lime', collar='rib', second='ink')  # Sendy Hero Tee
r(22, G, kind='suit', main='royal', trim='red', belt='red', buckle='yellow', emblem='shield', emblem_col='red', emblem2='yellow', cape='red')  # Captain Send Suit
r(25, G, kind='suit', main='steel', stuff='plastic', second='silver', trim='yellow', emblem='bolt', emblem_col='yellow', cape='red', pads='silver', belt='yellow', buckle='silver')  # Thunder Toy Suit
r(28, G, kind='jacket', main='black', stuff='rubber', trim='silver', neck='open', collar='lapel', studs='silver', emblem='star', emblem_col='magenta', zip_='silver')  # Spiky Rocker Outfit
r(31, G, kind='suit', main='navy', second='indigo', trim='gold', neck='open', collar='lapel', tie='red', buttons=2, button_col='gold', pockets=True)  # Slick Toy Suit
r(34, B.vest, kind='puffer', main='violet', second='aqua', trim='aqua')                                                # Founder Puffer Vest
r(37, G, kind='tee', main='sky', trim='white', emblem='diamond', emblem_col='white', collar='rib', second='white')   # Diamond Logo Tee
r(43, B.armour, kind='eagle', main='brown', second='cream', trim='gold')                                             # Paper Eagle Armour
r(46, G, kind='shirt', main='red', second='yellow', pattern='halves', collar='fold', buttons=2, button_col='white', emblem='bang', emblem_col='white')  # Half-Oops Shirt
r(50, G, kind='robe', main='gold', stuff='satin', trim='goldL', sash='red', collar='high')                            # Golden Robe
r(54, G, kind='tee', main='lavender', second='mint', pattern='yoke', trim='pink', emblem='llama', emblem_col='white', collar='rib')  # Llamacorn Tee
r(56, G, kind='shirt', main='white', stuff='cloth', collar='fold', tie='black', buttons=1, button_col='white', second='white')  # Secret Agent Shirt
r(68, B.pants, main='denim', stuff='cloth', belt=None, bib='denim', straps='denim', buttons='yellow', second='denimL', view=(200, -10))  # Dungarees
r(74, G, kind='suit', main='charcoal', second='silver', pattern='vstripes', n=18, trim='black', neck='open', collar='lapel', tie='magenta', buttons=2, button_col='gold')  # Pinstripe Suit
r(78, B.pants, main='black', stuff='cloth', belt='brown', buckle='silver', second='charcoal', view=(200, -10))                        # Black Jeans
r(81, G, kind='coat', main='white', stuff='cloth', trim='white', buttons=4, button_col='ink', collar='high', neck='open', emblem='circle', emblem_col='orange', pockets=True)  # Noodle Chef Coat
r(85, G, kind='jacket', main='black', stuff='gloss', trim='ink', neck='open', collar='lapel', tails=True, buttons=2, button_col='gold', second='charcoal')  # Tailcoat
r(88, B.pants, main='denimL', stuff='cloth', belt='brown', buckle='silver', patches='tan', second='denim', view=(200, -10))            # Dusty Jeans
r(91, G, kind='shirt', main='sky', second='white', pattern='hstripes', n=7, stuff='cloth', collar='fold', buttons=2, button_col='white', pockets=True, pocket_col='white')  # Pyjama Top
r(95, B.pants, main='red', stuff='cloth', belt='white', buckle=None, stripe='white', pockets=False, top_back=0.6, short=True, view=(200, -10))     # Track Shorts
r(98, G, kind='dress', main='pink', trim='white', flowers=('white', 'yellow', 'rose'), bow='white', collar='fold', second='white')  # Sunday Dress
r(102, B.cape_body, main='purple', lining='lime', clasp='gold', stars='lemon')                                        # Witch Cape
r(105, B.armour, kind='rocket', main='white', second='red', trim='cyan', glow_='cyan')                                # Rocket Mage Armour
r(109, G, kind='shirt', main='teal', second='lemon', pattern='hstripes', n=6, stuff='yarn', collar='rib')             # Striped Knit Shirt
r(112, B.armour, kind='lab', main='white', second='greyL', trim='cyan')                                               # Lab Suit
r(114, G, kind='shirt', main='red', trim='white', collar='fold', second='white', flowers=('white', 'yellow', 'pink'), buttons=2)  # Red Flower Shirt
r(115, G, kind='shirt', main='blue', trim='white', collar='fold', second='white', flowers=('white', 'yellow', 'sky'), buttons=2)  # Blue Flower Shirt
r(125, G, kind='jacket', main='royal', trim='white', stripes='white', zip_='silver', collar='high', neck='open', second='royal', emblem='star', emblem_col='white')  # Track Suit
r(128, B.wings_body, kind='dragon', main='green', second='lime')                                                     # Felt Dragon Wings
r(131, G, kind='tee', main='yellow', trim='ink', emblem='hex', emblem_col='ink', collar='rib', second='ink')         # Hexagon Tee
r(134, G, kind='shirt', main='white', trim='royal', collar='fold', second='royal', emblem='tick', emblem_col='green', buttons=2, button_col='royal')  # Ballot Shirt
r(139, B.necklace, chain='gold', pendant='dia')                                                                       # Gold Chain Necklace
r(146, G, kind='robe', main='red', stuff='satin', trim='gold', fur='white', collar='high', second='white', sash='gold', emblem='star', emblem_col='gold')  # Royal Toy Robes
r(156, G, kind='jacket', main='ink', stuff='gloss', trim='orange', neck='open', collar='high', second='orange', flames=('orange', 'yellow', 'red'), emblem='rocket', emblem_col='white', zip_='silver')  # Lil Rocket Threads
r(158, G, kind='shirt', main='aqua', stuff='felt', collar='fold', second='white', emblem='palm', emblem_col='green', buttons=2, flowers=('yellow', 'white'))  # Palm Shirt
r(160, B.pants, main='brass', stuff='cloth', belt='brown', buckle='gold', buttons='gold', second='bronze', view=(200, -10))             # Brass Trousers
r(163, G, kind='jacket', main='purple', trim='cyan', neck='open', collar='high', second='violet', emblem='controller', emblem_col='cyan', emblem2='white', zip_='silver', stripes='magenta')  # Gamer Jacket
r(167, G, kind='jacket', main='black', stuff='rubber', trim='charcoal', neck='open', collar='lapel', zip_='silver', second='charcoal', belt='black', buckle='silver')  # Biker Jacket
r(173, G, kind='jacket', main='charcoal', stuff='cloth', trim='black', hood='charcoal', second='black', emblem='plus', emblem_col='green')  # Hacker Hoodie
r(180, G, kind='tee', main='black', trim='magenta', emblem='bolt', emblem_col='magenta', pins=True, collar='rib', second='magenta')  # Punk Tee
r(182, G, kind='coat', main='red', stuff='felt', trim='gold', neck='open', collar='lapel', buttons=4, button_col='gold', second='cherry', belt='black', buckle='gold')  # Pirate Coat
r(187, G, kind='tee', main='orange', second='white', pattern='band', trim='white', emblem='rocket', emblem_col='white', collar='rib', stripes='white')  # Rocket Jersey
r(190, B.pants, main='denim', stuff='felt', belt='brown', buckle='gold', second='denimL', view=(200, -10))                             # Ranch Jeans
r(191, B.poncho, main='orange', stripe='teal', third='yellow', fringe='yellow')                                       # Comfy Poncho
r(194, G, kind='robe', main='sky', trim='white', clouds='white', sash='white', collar='high', second='white')          # Sky Sage Robe
r(201, G, kind='tee', main='red', second='yellow', pattern='yoke', trim='yellow', badge='red', collar='rib', emblem='star', emblem_col='yellow')  # Shift Worker Tee
r(204, G, kind='tee', main='mint', trim='teal', neck='v', collar='rib', second='teal')                                # V-Neck Tee
r(208, G, kind='tee', main='green', trim='white', emblem='arrow', emblem_col='white', collar='rib', second='white', dots=('lime',))  # Up Only Tee
r(210, G, kind='tee', main='lime', trim='forest', emblem='lizard', emblem_col='forest', collar='rib', second='forest')  # Lizard Tee
r(213, B.armour, kind='astro', main='silver', second='grey', trim='red')                                             # Tin Astronaut Suit
r(216, B.armour, kind='bubble', main='white', second='greyL', trim='orange')                                          # Bubble Space Suit
r(218, G, kind='robe', main='indigo', trim='lemon', sash='lemon', collar='high', second='lemon', emblem='star', emblem_col='lemon', dots=('lemon', 'white'))  # Sage Robe
r(225, G, kind='coat', main='green', stuff='felt', trim='brown', belt='brown', buckle='yellow', neck='v', collar=None, fringe=None, second='forest', lacing='brown')  # Felt Tunic
r(229, B.vest, kind='fur', main='tan', second='brown')                                                                # Fuzzy Fur Vest
r(235, G, kind='robe', main='pink', trim='magenta', sash='magenta', flowers=('white', 'rose', 'magenta'), collar='high', second='magenta', neck='v')  # Blossom Robe
r(239, B.wings_body, kind='fairy', main='aqua', trim='white')                                                         # Tissue Fairy Wings
r(242, B.armour, kind='tin', main='silver', second='steel', trim='gold')                                               # Tin Plate Armour
r(246, B.armour, kind='samurai', main='ink', second='cherry', trim='gold', glow_='red')                                # Samurai Toy Armour
r(248, G, kind='tee', main='grey', stuff='felt', trim='orange', emblem='gear', emblem_col='orange', collar='rib', second='orange')  # Workshop Tee
r(252, B.apron, main='brown', second='kraft', stuff='cloth', tools=True)                                              # Tinker Apron
r(256, B.apron, main='black', second='orange', stuff='cloth', flames=('orange', 'yellow', 'red'))                     # Flame Apron
r(260, G, kind='jacket', main='cream', stuff='cloth', trim='white', collar='fold', second='white', splats=('red', 'royal', 'yellow', 'green', 'pink'), buttons=2)  # Artist Smock
r(264, G, kind='robe', main='white', trim='sky', clouds='sky', sash='sky', collar='high', second='sky')                # Cloud Robes
r(270, G, kind='dress', main='magenta', stuff='felt', trim='yellow', dots=('yellow', 'cyan', 'lime', 'white'), bow='yellow', collar='rib', second='yellow')  # Party Dress
r(271, B.pants, main='orange', stuff='cloth', belt=None, bib='orange', straps='orange', buttons='silver', second='tangerine', view=(200, -10))  # Overalls
r(281, G, kind='jacket', main='sand', stuff='cloth', trim='caramel', hood='sand', second='caramel', emblem='square', emblem_col='caramel')  # Sandpit Hoodie
r(300, G, kind='tee', main='magenta', second='yellow', pattern='band', trim='yellow', collar='rib')                    # Bold Tee


# ================================================================ hand (70) and left hand (8)
r(3, K.ball, kind='balloon', main='sky', out=0.06)                                                                          # Water Balloon
r(6, K.ball, kind='snowball', out=0.04)                                                                                      # Snowball
r(9, K.gadget, kind='tincan', main='red')                                                                          # Tin-Can Phone
r(12, K.drink, kind='bottle', main='green', second='red', glass_=True)                                            # Fizzy Pop Bottle
r(17, K.ball, kind='cube', main='red', second='yellow', third='royal', out=0.06)                                            # Glow Puzzle Cube
r(20, K.gadget, kind='plush', out=0.02)                                                                                      # Sendy Plush
r(23, K.shield, kind='round', main='lime', second='ink', third='magenta', mark='S', mark_col='lime', face_out=True)           # Captain Send Shield
r(26, K.tool, kind='thunderhammer', main='red', second='wood', third='yellow')                                    # Squeaky Thunder Hammer
r(32, K.sign, flag=True, main='lime', second='lime', glyph_='S', third='ink', post='silver', w=0.5, h=0.34)        # Send Flag
r(41, K.gadget, kind='piggy', main='pink', out=0.06)                                                                          # Piggy Bank
r(47, K.gadget, kind='pillow', main='lavender', second='pink', out=0.08)                                                     # Cuddle Pillow
r(51, K.ball, kind='diamond', main='dia', out=0.06)                                                                           # Shiny Toy Diamond
r(58, K.gadget, kind='pistol', main='orange', second='yellow', third='lime')                                      # Squirt Pistol
r(64, K.tool, kind='wand', main='leaf', second='wood')                                                             # Stick Wand
r(65, K.tool, kind='starwand', main='yellow', second='pink')                                                       # Star Wand
r(69, K.tool, kind='rake', main='green', second='wood')                                                            # Toy Rake
r(70, K.tool, kind='saw', main='red', second='wood', third='silver')                                               # Toy Saw
r(75, K.sign, board='rrect', main='white', second='white', glyph_='soldout', third='ink')                           # "Sold Out" Sign
r(79, K.gadget, kind='skateboard', main='royal', second='orange', third='yellow', out=0.02)                                 # Toy Skateboard
r(82, K.ball, kind='riceball')                                                                                     # Rice Ball
r(83, K.tool, kind='cleaver', main='silver', second='woodD')                                                       # Toy Cleaver
r(89, K.tool, kind='pickaxe', main='steel', second='wood', out=0.08)                                                         # Toy Pickaxe
r(92, K.drink, kind='milkcup', main='sky', second='yellow')                                                        # Warm Milk Cup
r(93, K.gadget, kind='cloudpillow', main='white', out=0.06)                                                                  # Cloud Pillow
r(96, K.drink, kind='squeeze', main='royal', second='white')                                                       # Squeeze Bottle
r(99, K.gadget, kind='parasol', main='red', second='white', third='gold', out=0.06)                                          # Paper Parasol
r(100, K.gadget, kind='purse', main='magenta', second='white', third='pink')                                       # Bead Purse
r(103, K.tool, kind='witchwand', main='lime', second='black')                                                      # Witch Wand
r(106, K.tool, kind='axe', main='silver', second='woodD', third='red', glow_='cyan', out=0.12)                              # Rocket Mage Axe
r(107, K.tool, kind='nightaxe', main='ink', second='charcoal', third='violet', glow_='magenta', out=0.12)                    # Rocket Mage Night Axe
r(110, K.sign, flag=True, main='orange', second='pink', n_stripes=2, glyph_='sunset', third='yellow', post='wood')  # Sunset Flag
r(113, K.tool, kind='glowstick', main='lime', out=0.04)                                                                       # Glow Stick
r(116, K.drink, kind='coconut', second='red')                                                                       # Coconut Cup
r(118, K.drink, kind='jug', main='royal', liquid='sky', out=0.04)                                                            # Water Jug
r(119, K.drink, kind='baby', liquid='white', second='sky')                                                         # Baby Bottle
r(120, K.drink, kind='mocktail', liquid='pink', second='yellow', out=0.08)                                                   # Mocktail
r(121, K.drink, kind='glass', liquid='grape', second='violet')                                                     # Grape Juice
r(122, K.drink, kind='shake', liquid='rose', second='red')                                                         # Milkshake
r(123, K.drink, kind='juicebox', main='yellow')                                                                    # Apple Juice Box
r(126, K.ball, kind='sparkler', main='orange', second='yellow', third='white', out=0.12)                                     # Sparkler Ball
r(137, K.ball, kind='ring', main='pink', second='red')                                                             # Candy Ring
r(144, K.tool, kind='sceptre', main='red', second='purple')                                                        # Toy Sceptre
r(154, K.drink, kind='fizz', main='orange')                                                                        # Lil Rocket Fizz Cup
r(161, K.gadget, kind='grabber', main='red', second='yellow', third='lime')                                       # Grabber Claw
r(164, K.gadget, kind='controller', main='purple', out=0.02)                                                                 # Toy Controller
r(165, K.drink, kind='mug', main='lime', second='sendy')                                                           # Sendy Mug
r(172, K.gadget, kind='laptop', main='silver', second='cyan', third='lime', out=0.06)                                       # Toy Laptop
r(177, K.gadget, kind='blaster', main='aqua', second='yellow', third='pink')                                      # Bubble Blaster
r(183, K.tool, kind='hook', main='red', third='silver')                                                            # Toy Hook
r(185, K.ball, kind='bouncy', main='red', second='yellow', third='royal', out=0.06)                                          # Bouncy Ball
r(189, K.gadget, kind='lasso', main='tan', second='red', out=0.08)                                                           # Jump-Rope Lasso
r(207, K.sign, board='circle', main='green', second='green', glyph_='arrow', third='white')                        # Up Arrow
r(211, K.gadget, kind='jar', main='pink', second='white')                                                          # Candy Jar
r(217, K.gadget, kind='guitar', main='red')                                                                         # Toy Guitar
r(226, K.gadget, kind='bow', main='orange', second='royal', third='yellow', out=0.04)                                       # Suction-Cup Bow
r(228, K.tool, kind='foamaxe', main='orange', second='grey')                                                       # Foam Axe
r(231, K.gadget, kind='longbow', main='wood', second='brown')                                                      # Longbow
r(236, K.gadget, kind='fan', main='red', second='white', third='gold', face_out=True)                                             # Paper Fan
r(243, K.tool, kind='sword', main='sky', glow_='cyan')                                                             # Foam Spirit Sword
r(244, K.shield, kind='kite', main='silver', second='royal', face_out=True)                                                       # Tin Shield
r(247, K.tool, kind='katana', main='white', glow_='magenta')                                                       # Foam Katana
r(250, K.tool, kind='setsquare', main='orange')                                                                    # Toy Set Square
r(255, K.gadget, kind='nailgun', main='yellow', second='black', third='orange')                                   # Toy Nail Gun
r(258, K.tool, kind='cracker', main='orange', second='wood', third='silver', out=0.04)                                       # Egg Cracker Hammer
r(262, K.tool, kind='brush', main='royal', second='wood')                                                          # Paint Brush
r(263, K.gadget, kind='palette', out=0.08)                                                                                    # Paint Palette
r(267, K.tool, kind='staff', main='orange', second='woodD', third='silver', out=0.02)                                        # Maker's Staff
r(277, K.gadget, kind='tentacle', main='violet', second='pink')                                                    # Jelly Tentacle
r(284, K.tool, kind='charmstaff', main='pink', second='white', out=0.02)                                                     # Charm Staff
r(301, K.gadget, kind='phone', main='magenta', second='aqua', third='yellow')                                     # Toy Phone
r(29, K.sign, board='rrect', main='yellow', second='yellow', glyph_='oops', third='ink', left=True)                 # "Oops!" Sign
r(38, K.ball, kind='choc', main='gold')                                                                            # Chocolate Coin
r(44, K.ball, kind='egg', main='gold', second='white', out=0.02)                                                             # Golden Toy Egg
r(76, K.ball, kind='bigcoin', main='ink', out=0.1)                                                                          # Big SEND Coin
r(130, K.sign, board='arrow', main='yellow', second='orange', glyph_='fast', third='ink', left=True)                # Fast Lane Sign
r(133, K.sign, board='rrect', main='white', second='royal', glyph_='vote', third='green', left=True)                # Vote Sign
r(214, K.ball, kind='token', main='royal', second='yellow')                                                        # Toy Token
r(273, K.gadget, kind='seeds', main='kraft', second='green', third='pink')                                         # Seed Packet


# ================================================================ pet (22) and backdrop (1)
r(35, P.critter, kind='boat', main='aqua', second='white')                                                         # Sendy Bath Boat
r(40, P.critter, kind='fox', main='orange')                                                                        # Paper Fox Tail
r(147, P.bloop, main='mint')                                                                                       # Common Bloop
r(148, P.bloop, main='sky')                                                                                        # Uncommon Bloop
r(149, P.bloop, main='royal')                                                                                      # Rare Bloop
r(150, P.bloop, main='violet', glow_='magenta')                                                                    # Epic Bloop
r(151, P.bloop, main='goldL')                                                                                      # Legendary Bloop
r(152, P.bloop, main='magenta', glow_='cyan')                                                                      # Cosmic Bloop
r(193, P.cactus, main='green')                                                                                     # Uncommon Cactus Pot
r(196, P.cactus, main='green', flower='pink')                                                                      # Rare Cactus Pot
r(197, P.cactus, main='jade', flower='ruby')                                                                       # Legendary Cactus Pot
r(198, P.cactus, main='lime', flower='magenta')                                                                    # Cosmic Cactus Pot
r(221, P.critter, kind='bot', main='silver', second='cyan', third='red')                                          # Antenna Bot
r(237, P.critter, kind='butterfly', main='magenta', second='cyan', third='yellow')                                # Shifty Butterfly
r(251, P.critter, kind='cloud', main='white')                                                                      # Puff Cloud
r(259, P.pebble, main='greyL', pal=True)                                                                           # Pebble Pal
r(272, P.critter, kind='sprout', main='sand')                                                                      # Sprout Pal
r(288, P.pebble, main='grey')                                                                                      # Common Pebble
r(292, P.pebble, main='sand', second='brown')                                                                      # Uncommon Pebble
r(295, P.pebble, main='amethyst', crystal=True)                                                                    # Rare Pebble
r(297, P.critter, kind='toadstool', main='red')                                                                    # Toadstool Pal
r(299, P.critter, kind='jelly', main='pink', second='magenta')                                                     # Baby Jelly
r(170, P.backdrop, main='navy', second='kraft')                                                                     # Launch Day Backdrop

# ================================================================ Christmas (Sendy's Present Hunt: lib/seeds/presents.ts)
r(303, H.cone_hat, stuff='felt', main='scarlet', brim_=0, fur='snow', tip='pom', tip_col='snow', h=0.66, bend=0.06, flop=0.4)        # Santa Hat
r(304, H.cone_hat, stuff='felt', main='leaf', brim_=0, band_='red', tip='pom', tip_col='red', h=0.74, bend=0.14, flop=0.48)         # Elf Hat
r(305, H.horns, kind='antler', main='brown', band_='red', spikes='gold', view=(35, 8))                                            # Reindeer Antlers
r(306, G, kind='tee', main='red', second='snow', stuff='yarn', pattern='band', collar='rib', emblem='tree', emblem_col='leaf', emblem2='yellow')  # Christmas Jumper
r(307, G, kind='coat', main='scarlet', stuff='felt', trim='snow', fur='snow', belt='ink', buckle='gold', buttons=3, button_col='snow', neck='crew')  # Santa Suit
r(308, K.tool, kind='candycane', main='red', second='white')                                                                       # Candy Cane
r(309, K.gadget, kind='gift', main='red', second='yellow', out=0.04)                                                                # Wrapped Gift
r(310, K.ball, kind='globe', main='leaf', second='wood', out=0.04)                                                                  # Snow Globe
r(311, P.critter, kind='gingerbread', main='caramel', second='white', third='red')                                                 # Gingerbread Pal
r(312, P.critter, kind='snowman', main='snow', second='red', third='red')                                                          # Snowman Pal
r(313, E.nose, main='scarlet')                                                                                                          # Jingle Nose
r(314, E.glasses, shape='star', frame='gold', lens='red', fstuff='tin')                                                             # Tinsel Shades
r(315, P.snowy_night, main='navy', second='kraft')                                                                                  # Snowy Night Backdrop
r(316, H.cone_hat, stuff='felt', main='leaf', brim_=0, band_='red', stars=6, star_col='gold', tip='star', tip_col='yellow', h=0.72, bend=0.0, r0=0.32)  # Tree Topper Hat
r(317, E.glasses, shape='snowflake', frame='white', lens='sky', fstuff='plastic')                                                   # Snowflake Shades
r(318, E.side_bits, kind='earmuffs', main='snow', second='red', view=(-50, 6))                                                    # Fluffy Earmuffs
r(319, G, kind='tee', main='leaf', second='red', stuff='yarn', pattern='band', collar='rib', emblem='snowflake', emblem_col='snow', emblem2='red')  # Ugly Sweater
r(320, G, kind='coat', main='leaf', stuff='felt', trim='red', belt='ink', buckle='gold', buttons=2, button_col='gold', neck='crew')  # Elf Tunic
r(321, K.gadget, kind='bell', main='gold', second='red', out=0.04)                                                                 # Jingle Bell
r(322, K.drink, kind='mug', main='scarlet', liquid='cocoa', second='marsh')                                                       # Hot Cocoa
r(323, K.tool, kind='lollipop', main='red', second='white', third='leaf')                                                         # Peppermint Pop
r(324, P.critter, kind='bauble', main='magenta', second='gold', third='snow')                                                     # Bauble Pal
r(325, H.misc_head, kind='holly', main='leaf', second='scarlet', view=(-30, 10))                                                  # Holly Crown
r(326, P.critter, kind='penguin', main='ink', second='white', third='red')                                                        # Penguin Pal
r(327, P.northern_lights, main='ink', second='kraft')                                                                               # Northern Lights Backdrop

# ================================================================ the Sunken Treasure (chests on the deep sea floor: lib/seeds/sunken.ts)
r(328, H.crown, kind='royal', main='gold', velvet='teal')                                                                          # Sunken Crown
r(329, H.bicorne, stuff='satin', main='ink', trim='gold', cockade='gold')                                                          # Treasure Captain's Hat
r(330, B.necklace, chain='gold', pendant='coin')                                                                                   # Doubloon Chain
r(331, E.eyecaps, kind='patch', main='gold', second='ink')                                                                         # Golden Eye Patch
r(332, E.goggles, cup='brass', lens='aqua', strap='ink', rivets=True)                                                              # Brass Diver Goggles
r(333, E.side_bits, kind='earrings', main='gold')                                                                                  # Gold Hoop Earrings
r(334, G, kind='coat', main='ink', stuff='satin', trim='gold', epaulettes='gold', neck='open', collar='lapel', buttons=6, button_col='gold', second='navy', belt='brown', buckle='gold')  # Pirate Captain's Coat
r(335, B.cape_body, main='teal', lining='aqua', clasp='gold', stars='white')                                                       # Tidal Cape
r(336, K.tool, kind='cutlass', main='silver', second='brown', third='white')                                                       # Pirate Cutlass
r(337, K.drink, kind='bottle', main='sky', second='kraft', glass_=True)                                                            # Message in a Bottle
r(338, K.tool, kind='trident', main='aqua', second='goldL')                                                                        # Sea King's Trident
r(339, P.critter, kind='parrot', main='scarlet', second='yellow', third='blue')                                                    # Parrot Pal
# ...and in the wrecks on the deep floor, each its ship's and its time's (lib/seeds/wardrobe-catalogue.json `wreck`)
r(340, K.tool, kind='spyglass', main='brass', second='woodD')                                                                     # Captain's Spyglass (the pirate galleon, 1715)
r(341, H.headband, kind='bandana', main='ink', pattern='white', view=(40, 12))                                                    # Jolly Roger Bandana
r(342, K.tool, kind='map', main='kraft', second='red')                                                                            # Old Treasure Map
r(343, H.brimmed, kind='top', main='black', band_='white', stuff='satin')                                                         # First-Class Top Hat (the Titanic, 1912)
r(344, B.necklace, chain='gold', pendant='sapphire')                                                                              # Sapphire Pendant
r(345, K.tool, kind='pocketwatch', main='gold', second='cream')                                                                   # Brass Pocket Watch
r(346, H.ballcap, main='navy', bill='navy', mark='star', mark_col='gold')                                                         # Battleship Ball Cap (the battleship, 1944)
r(347, K.tool, kind='binoculars', main='ink', second='grey')                                                                      # Navy Binoculars
r(348, G, kind='coat', main='navy', stuff='felt', trim='black', neck='open', collar='lapel', buttons=6, button_col='brass', second='navy')  # Navy Pea Coat
r(349, H.beanie, stuff='yarn', main='navy', cuff='navy')                                                                          # Submariner's Watch Cap (the submarine, 1943)
r(350, E.side_bits, kind='headphones', main='ink', second='gunmetal')                                                             # Sonar Headphones
r(351, K.tool, kind='compass', main='brass', second='cream')                                                                      # Submarine Compass
r(352, H.helmet, main='steel', stuff='tin', trim='bronze', horns='cream')                                                         # Viking Helmet (the longship, about 900)
r(353, K.shield, kind='round', main='red', second='cream', third='bronze', mark='star', mark_col='gold', face_out=True)            # Viking Round Shield
r(354, K.tool, kind='axe', main='steel', second='wood')                                                                           # Viking Bearded Axe

# ================================================================ Season Hall's face pieces (idx 5: the face, never the eyes)
r(356, E.nose, main='magenta')                                                                                           # Disco Nose
r(357, E.mouth_bits, kind='gum', main='aqua', view=(35, 4))                                                              # Bubblegum Pop
r(358, E.moustache, kind='curly', main='tangerine', stuff='felt')                                                        # Handlebar Moustache
r(359, E.ears, kind='elf', main='lavender', second='pink', stuff='felt', view=(50, 6))                                   # Pixie Ears
r(360, E.face_mask, kind='hero', main='lime')                                                                            # Lime Hero Mask
r(361, E.face_mask, kind='party', main='ink', trim='gold', feather='lime')                                               # Masquerade Mask
r(362, E.moustache, kind='horseshoe', main='ice')                                                                        # Frost Moustache
r(363, E.face_mask, kind='party', main='grape', trim='cyan', feather='magenta')                                          # Cosmic Masquerade

# ================================================================ Map finds (game/meta/finds.json: one place each)
r(364, H.misc_head, kind='pirate', main='teal')                                                                          # Barnacle Tricorn (the wrecks)
r(365, K.sign, flag=True, main='white', second='sky', glyph_='S', third='magenta', post='silver', w=0.5, h=0.34)         # Summit Flag (the Spire)
r(366, G, kind='tee', main='ink', second='lime', trim='lime', emblem='bang', emblem_col='lime', emblem2='ink', collar='rib')  # Shredlands Race Jersey
r(369, E.side_bits, kind='earrings', main='red', second='gold', view=(-55, 4))                                           # Bauble Earrings (the Christmas trees)
r(370, E.nose, main='white', glow_=False)                                                                                # Zinc Nose (the surf breaks)
r(372, H.ballcap, main='white', bill='leaf', mark='tick', mark_col='leaf')                                               # Clubhouse Golf Cap (the golf course)
r(373, K.shield, kind='kite', main='royal', second='gold', face_out=True)                                                # Sendlands Squire Shield
r(374, K.ball, kind='bouncy', main='white', second='ink', third='lime', out=0.06)                                        # Sendium Match Ball (Send Sports)
r(375, B.vest, kind='puffer', main='red', second='white', trim='white')                                                  # Ski Patrol Puffer (the ski resort)

# ================================================================ Shoes (slot 10, Season Hall's: t_feet.py)
r(376, T.shoes, kind='sneaker', main='sky', second='white', sole='white', lace='white', mark='star', mark_col='royal')    # Canvas Sneakers
r(377, T.shoes, kind='rain', main='yellow', second='navy', sole='navy')                                                  # Puddle Boots
r(378, T.shoes, kind='slipper', main='lavender', second='white', pom='pink')                                             # Snooze Slippers
r(379, T.shoes, kind='hightop', main='red', second='white', sole='white', lace='white', mark='circle', mark_col='white')  # High-Top Kicks
r(380, T.shoes, kind='hiking', main='brown', second='orange', sole='charcoal', lace='red', trim='orange')                 # Trail Hikers
r(381, T.shoes, kind='duck', main='tan', second='forest', sole='cocoa', lace='cream')                                    # Duck Boots
r(382, T.shoes, kind='moon', main='white', second='silver', sole='grey', mark='star4', mark_col='royal')                 # Moon Boots
r(383, T.shoes, kind='ranch', main='caramel', second='cream', sole='cocoa', mark='star', mark_col='silver')               # Ranch Boots
r(384, T.shoes, kind='runner', main='ink', second='white', sole='white', lace='lime', mark='bolt', mark_col='lime', glow_='lime')  # Neon Runners
r(385, T.shoes, kind='rocket', main='silver', second='red', sole='charcoal', glow_='orange', trim='red')                  # Rocket Boots
r(386, T.shoes, kind='loafer', main='black', second='gold', gem='ruby')                                                  # Gold Bar Loafers
r(387, T.shoes, kind='crystal', main='ice', second='white', gem='dia', trim='cyan')                                      # Crystal Slippers
r(388, T.shoes, kind='jet', main='lime', second='ink', sole='ink', glow_='lime', mark='bolt', trim='gold')                 # Send Jet Boots

# ================================================================ Sendy's New Year Hunt (January 2027: a piece a day, t_newyear.py)
r(456, N.year_glasses, view=(14, 6))                                                                                    # 2027 Party Glasses
r(457, N.countdown_hat, view=(16, 8))                                                                                   # Countdown Party Hat
r(458, N.party_horn, view=(48, 6))                                                                                      # Party Horn
r(459, N.sparkler)                                                                                                      # Midnight Sparkler
r(460, N.dance_shoes)                                                                                                   # Golden Dance Shoes
r(461, N.tuxedo, view=(150, 10))                                                                                          # Midnight Tuxedo
r(462, N.toast)                                                                                                         # Fizzy Toast
r(464, N.disco_pal, view=(20, 6))                                                                                       # Disco Ball Pal
r(466, N.rocket_pack, view=(200, 8))                                                                                    # Firework Rocket Pack
r(467, N.ball_drop, view=(18, 8))                                                                                       # Ball Drop Crown
r(468, N.popper)                                                                                                        # Confetti Popper
r(469, B.necklace, chain='gold', pendant='clock', view=(20, 6))                                                         # Midnight Clock Medal
r(470, N.firework_wings, view=(196, 6), no_sparkle=True)                                                                # 2027 Firework Wings (every piece found)


FEET_RING = {'body': (0.05, 0.64), 'head': (0.12, 0.7), 'eyes': (0.19, 0.76), 'face': (0.26, 0.82)}   # (height, radius)
ATTACH_AT = {'body': Vector((0.0, 0.0, BODY_Z)), 'head': Vector(FIT['head']), 'eyes': Vector((0.0, FACE_Y, EYE_Z)),
             'face': Vector((0.0, FACE_Y, EYE_Z))}


def turn_out(item):
    """A held piece's bulk goes away from the body (a sign's board, a rake's head): to +x for a right-hand piece (an
    either-hand one: the game gives it a half turn in the left hand, avatar.js hang), to -x for a left-hand one. A
    piece built the other way round turns half round about its handle. Returns whether it turned."""
    lo, hi = bounds([o for o in tree(item.rig.root) if o.type == 'MESH'])
    inner, outer = (-lo.x, hi.x) if item.slot == 'hand' else (hi.x, -lo.x)
    if inner <= outer + 0.02:
        return False
    for o in item.rig.root.children:
        o.matrix_basis = Matrix.Rotation(math.pi, 4, 'Z') @ o.matrix_basis
    return True


def build_one(it):
    fn, p = RECIPES[it['id']]
    p = dict(p)
    stuff, trim, view = p.pop('stuff', None), p.pop('trim_stuff', None), p.pop('view', None)
    face_out, out = p.pop('face_out', False), p.pop('out', 0.0)
    plain = p.pop('no_sparkle', False)
    item = Item(it, stuff, trim)
    fn(item, **p)
    if it['slot'] == 'body':
        B.flush(item)                           # on the body, no gap (t_body.py FLUSH)
    elif it['slot'] == 'face':
        E.over_seat(item)                       # a beard hangs over a body piece's seat, not through it
    if it['slot'] in ('hand', 'handLeft'):
        # held: its bulk away from the body; a wide flat one (a shield, a fan) side-on, facing out; and, where a
        # swinging arm still brings it to the body, a little further out in the mitten (clip.py's hold search)
        sx = 1 if it['slot'] == 'hand' else -1
        yaw, pitch = view or ICON_VIEW[it['slot']]
        if face_out:
            for o in item.rig.root.children:
                o.matrix_basis = Matrix.Rotation(sx * math.pi / 2, 4, 'Z') @ o.matrix_basis
            yaw -= sx * 90
        if turn_out(item):
            yaw += 180                          # (its icon still shows its front)
        if face_out or yaw != (view or ICON_VIEW[it['slot']])[0]:
            view = (yaw, pitch)
        for o in item.rig.root.children:
            o.matrix_basis = Matrix.Translation((sx * out, 0, 0)) @ o.matrix_basis
    if it['tier'] == 5 and not plain:
        objs = [o for o in tree(item.rig.root) if o.type == 'MESH']
        lo, hi = bounds(objs)
        c = (lo + hi) / 2
        size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
        width = max(hi.x - lo.x, hi.y - lo.y)
        rad = max(0.2, 0.62 * width + 0.06)
        if it['slot'] in FEET_RING:
            # a worn piece's stars circle the Sendling's feet, clear of its swinging arms and of everything else worn
            # (each slot its own ring, so two cosmic pieces never cross; the feet reach 0.55 out when running)
            h, rad = FEET_RING[it['slot']]
            c = Vector((0.0, 0.0, h)) - ATTACH_AT[it['slot']]
            sparkles(item, c, rad, size=max(0.035, 0.05 * size), tilt=0.0)
        else:
            # a held piece's or a pet's stars circle over its top, clear of the hand, the body and the arm's swing
            sparkles(item, Vector((c.x, c.y, hi.z + 0.08)), min(rad, 0.2), size=max(0.035, 0.05 * size), tilt=0.0)
    return finish_item(item, view)


def build_all(only=(), shard=None):
    cat = catalogue()
    bad, done = [], 0
    for i, it in enumerate(cat):
        if only and it['id'] not in only:
            continue
        if shard and i % shard[1] != shard[0]:
            continue
        if it['id'] not in RECIPES:
            if only:
                print('NO RECIPE', it['id'], it['name'], flush=True)
            continue
        try:
            build_one(it)
            done += 1
        except (Exception, SystemExit) as e:
            import traceback
            traceback.print_exc()
            print('FAILED', it['id'], it['name'], e, flush=True)
            bad.append(it['id'])
    print(f'items built: {done}', flush=True)
    if bad:
        raise SystemExit('items failed: ' + ', '.join(map(str, bad)))
