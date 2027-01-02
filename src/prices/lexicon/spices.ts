import { entry as e } from './entry.ts';

export const spices = [
  e('salt', 'dry', 'g', 'salz', { prefixes: 'speise jod meer tafel' }),
  e('black-pepper', 'dry', 'g', 'pfeffer', { phrases: 'schwarzer pfeffer|pfeffer schwarz', refuse: 'weiß' }),
  e('sweet-paprika', 'dry', 'g', 'paprikapulver', {
    phrases: 'paprika edelsüß',
    refuse: 'rosenscharf geräuchert',
  }),
  e('chilli-flakes', 'dry', 'g', 'chiliflocken'),
  e('caraway', 'dry', 'g', 'kümmel'),
  e('cumin', 'dry', 'g', 'kreuzkümmel cumin'),
  e('cinnamon', 'dry', 'g', 'zimt', { refuse: 'stangen' }),
  e('turmeric', 'dry', 'g', 'kurkuma'),
  e('nutmeg', 'dry', 'g', 'muskatnuss muskat'),
  e('bay-leaf', 'dry', 'g', 'lorbeerblätter lorbeer'),
  e('marjoram', 'dry', 'g', 'majoran'),
  e('thyme', 'dry', 'g', 'thymian'),
  e('oregano', 'dry', 'g', 'oregano'),
  e('juniper', 'dry', 'g', 'wacholderbeeren'),
];
