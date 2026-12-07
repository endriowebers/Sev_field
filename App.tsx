import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { View, ActivityIndicator, Linking, Alert } from 'react-native';
import { useFonts, Orbitron_700Bold } from '@expo-google-fonts/orbitron';
import { SpaceGrotesk_400Regular } from '@expo-google-fonts/space-grotesk';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import HomeScreen from './src/screens/HomeScreen';
import NewExperimentScreen from './src/screens/NewExperimentScreen';
import PlotGridScreen from './src/screens/PlotGridScreen';
import VisualEvaluationScreen from './src/screens/VisualEvaluationScreen';
import ExportScreen from './src/screens/ExportScreen';
import { theme } from './src/theme';
import { initDatabase } from './src/database';
import {
  ensureBuiltInCroquisSeeded,
  importBundleText,
  readJsonTextFromPickedFile,
} from './src/utils/experimentManager';
import { useExperimentStore } from './src/store/useExperimentStore';

const Stack = createNativeStackNavigator();

export default function App() {
  const [fontsLoaded] = useFonts({
    Orbitron: Orbitron_700Bold,
    'Space Grotesk': SpaceGrotesk_400Regular,
  });

  React.useEffect(() => {
    initDatabase();
    ensureBuiltInCroquisSeeded();

    const handleIncomingFileUrl = async (url: string | null) => {
      if (!url) return;
      if (!url.startsWith('content://') && !url.startsWith('file://')) return;

      try {
        const jsonText = await readJsonTextFromPickedFile(url, '');
        const { currentExperimentId, startExperiment } = useExperimentStore.getState();
        const result = importBundleText(jsonText, currentExperimentId);

        if (result.kind === 'sync') {
          Alert.alert(
            'Avaliações Mescladas!',
            `${result.insertedCount ?? 0} nota(s) de "${result.evaluator || 'Colega'}" foram sincronizadas no ensaio "${result.experimentName}".`
          );
        } else {
          startExperiment(result.experimentId, result.experimentName);
          Alert.alert(
            'Croqui Importado!',
            `"${result.experimentName}" foi importado zerado com ${result.plotsCount} parcelas, pronto para avaliação.`
          );
        }
      } catch (err: any) {
        console.warn('Falha ao importar arquivo aberto externamente:', err);
        Alert.alert(
          'Arquivo não reconhecido',
          err?.message || 'O arquivo aberto não é um croqui (.json/.zip) válido do SevField.'
        );
      }
    };

    Linking.getInitialURL().then(handleIncomingFileUrl).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => {
      handleIncomingFileUrl(event.url);
    });

    return () => {
      sub.remove();
    };
  }, []);

  if (!fontsLoaded) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.colors.background }}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer>
      <StatusBar style="dark" />
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.colors.background },
        }}
      >
        <Stack.Screen name="Home" component={HomeScreen} />
        <Stack.Screen name="NewExperiment" component={NewExperimentScreen} />
        <Stack.Screen name="PlotGrid" component={PlotGridScreen} />
        <Stack.Screen name="VisualEvaluation" component={VisualEvaluationScreen} />
        <Stack.Screen name="Export" component={ExportScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
