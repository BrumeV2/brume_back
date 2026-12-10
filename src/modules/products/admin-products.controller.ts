import {
  Body,
  Controller,
  Get,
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
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrorDto } from '../../common/dto/api-error.dto';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminPermission } from '../../common/security/admin-permissions';
import { Role } from '../users/entities/user.entity';
import { AdminProductsService } from './admin-products.service';
import { AdminProductDto, ProductChangeDto } from './dto/admin-product.dto';
import { CreateProductDto } from './dto/create-product.dto';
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
@UseGuards(RolesGuard, PermissionsGuard)
@Controller('admin/products')
export class AdminProductsController {
  constructor(private readonly adminProducts: AdminProductsService) {}

  @Post()
  @RequirePermissions(AdminPermission.CATALOG_WRITE)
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
  @RequirePermissions(AdminPermission.CATALOG_READ)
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
  @RequirePermissions(AdminPermission.CATALOG_WRITE)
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

  @Get(':id/changes')
  @RequirePermissions(AdminPermission.CATALOG_READ)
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
}
