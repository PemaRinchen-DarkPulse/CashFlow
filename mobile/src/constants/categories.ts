import { Ionicons } from '@expo/vector-icons';
import { ComponentProps } from 'react';

import { Colors } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export type TxType = 'income' | 'expense';

export type Category = { name: string; icon: IconName; color: string; type: TxType };

export const CATEGORIES: Category[] = [
  { name: 'Shopping', icon: 'cart', color: Colors.purple, type: 'expense' },
  { name: 'Transport', icon: 'car', color: Colors.lightPurple, type: 'expense' },
  { name: 'Food', icon: 'restaurant', color: Colors.pink, type: 'expense' },
  { name: 'Entertainment', icon: 'film', color: Colors.orange, type: 'expense' },
  { name: 'Bills', icon: 'flash', color: '#2F80ED', type: 'expense' },
  { name: 'Health', icon: 'medkit', color: '#1BA3B8', type: 'expense' },
  { name: 'Education', icon: 'school', color: '#8E5BD8', type: 'expense' },
  { name: 'Salary', icon: 'briefcase', color: Colors.green, type: 'income' },
  { name: 'Freelance', icon: 'laptop', color: '#2F9E8F', type: 'income' },
  { name: 'Gift', icon: 'gift', color: '#E0577A', type: 'income' },
  { name: 'Other', icon: 'cash', color: '#C2793B', type: 'income' },
];

export function categoryOf(name: string): Category {
  return CATEGORIES.find((c) => c.name === name) ?? CATEGORIES[0];
}
