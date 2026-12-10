import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrorDto } from '../../common/dto/api-error.dto';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../users/entities/user.entity';
import { AdminProductsService } from './admin-products.service';
import { AdminStockService } from './admin-stock.service';
import { AdminProductDto, ProductChangeDto } from './dto/admin-product.dto';
import { CreateProductDto } from './dto/create-product.dto';
import {
  StockAdjustmentDto,
  StockLevelDto,
  StockMovementDto,
} from './dto/stock-adjustment.dto';
import { UpdateProductDto } from './dto/update-product.dto';

// Origin n'est pas déclaré : le navigateur l'envoie seul et Swagger UI ne peut pas le fixer.
// Il doit figurer dans CORS_ORIGIN (garde CSRF globale).
const CsrfHeader = () =>
  ApiHeader({
    name: 'X-CSRF-Protection',
    required: true,
    schema: { type: 'string', enum: ['1'] },
  });

const IdParam = () => ApiParam({ name: 'id', format: 'uuid' });
const FormatIdParam = () => ApiParam({ name: 'formatId', format: 'uuid' });
const uuid = new ParseUUIDPipe({ version: '4' });

// Session valide (garde globale) puis rôle ADMIN : un client reçoit 403
@ApiTags('admin-catalog')
@ApiCookieAuth('sessionCookie')
@ApiResponse({ status: 401, type: ApiErrorDto, description: 'UNAUTHENTICATED' })
@ApiResponse({
  status: 403,
  type: ApiErrorDto,
  description:
    'FORBIDDEN : rôle ADMIN requis. CSRF_INVALID : Origin ou X-CSRF-Protection invalide (session par cookie).',
})
@Roles(Role.ADMIN)
@UseGuards(RolesGuard)
@Controller('admin/products')
export class AdminProductsController {
  constructor(
    private readonly adminProducts: AdminProductsService,
    private readonly adminStock: AdminStockService,
  ) {}

  @Post()
  @ApiOperation({
    summary: 'Créer un produit avec ses formats (US-080)',
    description:
      'Création atomique : produit, formats et ingrédients sont enregistrés ensemble ou pas du tout. Brouillon par défaut.',
  })
  @CsrfHeader()
  @ApiCreatedResponse({ type: AdminProductDto })
  @ApiResponse({
    status: 400,
    type: ApiErrorDto,
    description: 'VALIDATION_ERROR : champ invalide ou ingrédient introuvable.',
  })
  @ApiResponse({
    status: 409,
    type: ApiErrorDto,
    description:
      'VALIDATION_ERROR : référence de format déjà utilisée (details[].field = formats.{index}.sku).',
  })
  create(@CurrentUser('id') userId: string, @Body() dto: CreateProductDto) {
    return this.adminProducts.create(dto, userId);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Détail back-office d’un produit, brouillon compris (US-081)',
    description: 'Fournit la `version` à renvoyer dans PATCH.',
  })
  @IdParam()
  @ApiOkResponse({ type: AdminProductDto })
  @ApiResponse({ status: 404, type: ApiErrorDto, description: 'NOT_FOUND' })
  findOne(@Param('id', uuid) id: string) {
    return this.adminProducts.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Modifier un produit (US-081), sans effet sur les commandes passées',
    description:
      'Seuls les champs présents sont modifiés. Modification atomique : tout ou rien. `version` doit être la version courante, sinon 409 VERSION_CONFLICT. Chaque modification effective incrémente la version et est journalisée.',
  })
  @IdParam()
  @CsrfHeader()
  @ApiOkResponse({ type: AdminProductDto })
  @ApiResponse({
    status: 400,
    type: ApiErrorDto,
    description:
      'VALIDATION_ERROR : champ invalide, ingrédient ou format introuvable, référence modifiée (immutable), couple conditionnement + grammage répété.',
  })
  @ApiResponse({ status: 404, type: ApiErrorDto, description: 'NOT_FOUND' })
  @ApiResponse({
    status: 409,
    type: ApiErrorDto,
    description:
      'VERSION_CONFLICT : produit modifié entre-temps. VALIDATION_ERROR : référence de nouveau format déjà utilisée.',
  })
  update(
    @Param('id', uuid) id: string,
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.adminProducts.update(id, dto, userId);
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Archiver un produit : retrait de la vente sans suppression (US-082)',
    description:
      'Le produit disparaît du catalogue, de la fiche, des similaires et des filtres ; il ne peut plus être ajouté au panier et les paniers qui le contiennent sont bloqués à la revalidation. Formats, journal et historique de stock sont conservés : les commandes passées gardent leurs références. Idempotent : archiver un produit déjà archivé renvoie 200 sans nouvelle version ni entrée de journal.',
  })
  @IdParam()
  @CsrfHeader()
  @ApiOkResponse({ type: AdminProductDto })
  @ApiResponse({ status: 404, type: ApiErrorDto, description: 'NOT_FOUND' })
  archive(@Param('id', uuid) id: string, @CurrentUser('id') userId: string) {
    return this.adminProducts.archive(id, userId);
  }

  @Get(':id/changes')
  @ApiOperation({
    summary: 'Journal des modifications d’un produit (US-081)',
    description:
      'Les 100 plus récentes, de la plus récente à la plus ancienne.',
  })
  @IdParam()
  @ApiOkResponse({ type: [ProductChangeDto] })
  @ApiResponse({ status: 404, type: ApiErrorDto, description: 'NOT_FOUND' })
  findChanges(@Param('id', uuid) id: string) {
    return this.adminProducts.findChanges(id);
  }

  @Post(':id/formats/:formatId/stock-adjustments')
  @ApiOperation({
    summary: 'Ajuster le stock d’un format (US-005)',
    description:
      'Entrée (`delta` positif) ou sortie (`delta` négatif), avec motif. Le format est verrouillé pendant l’opération : deux ajustements simultanés s’appliquent l’un après l’autre, sans perte. Le stock ne passe jamais sous zéro. Chaque ajustement est historisé ; la disponibilité publique est recalculée immédiatement.',
  })
  @IdParam()
  @FormatIdParam()
  @CsrfHeader()
  @ApiCreatedResponse({ type: StockLevelDto })
  @ApiResponse({
    status: 400,
    type: ApiErrorDto,
    description:
      'VALIDATION_ERROR : delta nul ou hors bornes, motif absent ou trop court, stock résultant au-delà du maximum.',
  })
  @ApiResponse({
    status: 404,
    type: ApiErrorDto,
    description: 'NOT_FOUND : format absent ou appartenant à un autre produit.',
  })
  @ApiResponse({
    status: 409,
    type: ApiErrorDto,
    description:
      'OUT_OF_STOCK : la sortie rendrait le stock négatif. STOCK_CONFLICT : `expectedStock` ne correspond plus au stock actuel.',
  })
  adjustStock(
    @Param('id', uuid) id: string,
    @Param('formatId', uuid) formatId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: StockAdjustmentDto,
  ) {
    return this.adminStock.adjust(id, formatId, dto, userId);
  }

  @Get(':id/formats/:formatId/stock-movements')
  @ApiOperation({
    summary: 'Historique du stock d’un format (US-005)',
    description:
      'Les 100 mouvements les plus récents, du plus récent au plus ancien.',
  })
  @IdParam()
  @FormatIdParam()
  @ApiOkResponse({ type: [StockMovementDto] })
  @ApiResponse({ status: 404, type: ApiErrorDto, description: 'NOT_FOUND' })
  findStockMovements(
    @Param('id', uuid) id: string,
    @Param('formatId', uuid) formatId: string,
  ) {
    return this.adminStock.findMovements(id, formatId);
  }
}
