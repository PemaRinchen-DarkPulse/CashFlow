import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { ComponentProps } from 'react';

type Props = { name: ComponentProps<typeof Ionicons>['name']; size: number; color: string };

/** An Ionicon, except for the trophy: budgets and goals use Material's cup instead. */
export function AppIcon({ name, size, color }: Props) {
  if (name === 'trophy' || name === 'trophy-outline') {
    return <MaterialIcons name="emoji-events" size={size} color={color} />;
  }
  return <Ionicons name={name} size={size} color={color} />;
}
