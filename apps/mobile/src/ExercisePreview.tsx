import React from 'react';
import { Image, View } from 'react-native';
import type { Exercise } from './exercises';
import { EXERCISE_IMAGES } from './exerciseImages';
import Pose from './Pose';

export default function ExercisePreview({
  exercise,
  height,
  radius = 12,
}: {
  exercise: Exercise;
  height: number;
  radius?: number;
}): React.ReactElement {
  const source = EXERCISE_IMAGES[exercise.name];
  if (source) {
    return (
      <View
        style={{
          width: '100%',
          height,
          borderRadius: radius,
          overflow: 'hidden',
          backgroundColor: '#14161A',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Image
          source={source}
          style={{ width: '100%', height }}
          resizeMode="contain"
        />
      </View>
    );
  }
  return <Pose exercise={exercise} height={height} />;
}
